-- Master Data
create table warehouses (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  location text,
  created_at timestamptz not null default now()
);

create table locations (
  id uuid primary key default gen_random_uuid(),
  warehouse_id uuid not null references warehouses(id),
  code text not null,
  created_at timestamptz not null default now(),
  unique(warehouse_id, code)
);

create table products (
  id uuid primary key default gen_random_uuid(),
  sku text not null unique,
  name text not null,
  description text,
  category text,
  unit text not null default 'pcs',
  created_at timestamptz not null default now()
);

-- Inbound
create table inbound_orders (
  id uuid primary key default gen_random_uuid(),
  order_no text not null unique,
  warehouse_id uuid not null references warehouses(id),
  status text not null default 'draft' check (status in ('draft','pending','receiving','completed')),
  notes text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table inbound_items (
  id uuid primary key default gen_random_uuid(),
  inbound_order_id uuid not null references inbound_orders(id) on delete cascade,
  product_id uuid not null references products(id),
  expected_qty integer not null check (expected_qty > 0),
  received_qty integer not null default 0 check (received_qty >= 0),
  location_id uuid references locations(id)
);

-- Inventory
create table inventory (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id),
  warehouse_id uuid not null references warehouses(id),
  location_id uuid not null references locations(id),
  quantity integer not null default 0 check (quantity >= 0),
  updated_at timestamptz not null default now(),
  unique(product_id, warehouse_id, location_id)
);

create table inventory_transactions (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id),
  warehouse_id uuid not null references warehouses(id),
  type text not null check (type in ('inbound','outbound','adjustment')),
  quantity_change integer not null,
  reference_type text not null check (reference_type in ('inbound_order','outbound_order','manual')),
  reference_id uuid not null,
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id)
);

-- Outbound
create table outbound_orders (
  id uuid primary key default gen_random_uuid(),
  order_no text not null unique,
  warehouse_id uuid not null references warehouses(id),
  customer_name text not null,
  status text not null default 'draft' check (status in ('draft','pending','picking','shipped','completed','cancelled')),
  notes text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table outbound_items (
  id uuid primary key default gen_random_uuid(),
  outbound_order_id uuid not null references outbound_orders(id) on delete cascade,
  product_id uuid not null references products(id),
  requested_qty integer not null check (requested_qty > 0),
  picked_qty integer not null default 0 check (picked_qty >= 0),
  shipped_qty integer not null default 0 check (shipped_qty >= 0)
);

-- Profiles (extends auth.users)
create table profiles (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null unique references auth.users(id) on delete cascade,
  role text not null default 'operator' check (role in ('admin','operator','viewer')),
  warehouse_id uuid references warehouses(id),
  display_name text not null
);

-- Auto-create profile on signup
create or replace function handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (auth_user_id, role, display_name)
  values (new.id, 'operator', coalesce(new.raw_user_meta_data->>'display_name', new.email));
  return new;
end;
$$ language plpgsql security definer;

create or replace trigger on_auth_user_created
  after insert on auth.users
  for each row execute function handle_new_user();

-- Receive inbound items: upsert inventory + log transactions
create or replace function receive_inbound(p_inbound_order_id uuid, p_received_by uuid)
returns void as $$
declare
  item record;
  wh_id uuid;
begin
  select warehouse_id into wh_id from inbound_orders where id = p_inbound_order_id;

  for item in
    select ii.id, ii.product_id, ii.received_qty, ii.location_id
    from inbound_items ii
    where ii.inbound_order_id = p_inbound_order_id and ii.received_qty > 0
  loop
    insert into inventory (product_id, warehouse_id, location_id, quantity)
    values (item.product_id, wh_id, item.location_id, item.received_qty)
    on conflict (product_id, warehouse_id, location_id)
    do update set quantity = inventory.quantity + item.received_qty, updated_at = now();

    insert into inventory_transactions (product_id, warehouse_id, type, quantity_change, reference_type, reference_id, created_by)
    values (item.product_id, wh_id, 'inbound', item.received_qty, 'inbound_order', p_inbound_order_id, p_received_by);
  end loop;

  update inbound_orders set status = 'completed', updated_at = now() where id = p_inbound_order_id;
end;
$$ language plpgsql;

-- Ship outbound: check stock, deduct, log
create or replace function ship_outbound(p_outbound_order_id uuid, p_shipped_by uuid)
returns void as $$
declare
  item record;
  wh_id uuid;
  current_stock integer;
begin
  select warehouse_id into wh_id from outbound_orders where id = p_outbound_order_id;

  for item in
    select oi.id, oi.product_id, oi.shipped_qty
    from outbound_items oi
    where oi.outbound_order_id = p_outbound_order_id and oi.shipped_qty > 0
  loop
    select coalesce(sum(quantity), 0) into current_stock
    from inventory
    where product_id = item.product_id and warehouse_id = wh_id;

    if current_stock < item.shipped_qty then
      raise exception 'Insufficient stock for product %. Available: %, requested: %',
        item.product_id, current_stock, item.shipped_qty;
    end if;

    update inventory
    set quantity = quantity - item.shipped_qty, updated_at = now()
    where id = (
      select id from inventory
      where product_id = item.product_id and warehouse_id = wh_id and quantity >= item.shipped_qty
      order by quantity desc limit 1
    );

    if not found then
      perform deduct_inventory_spread(item.product_id, wh_id, item.shipped_qty);
    end if;

    insert into inventory_transactions (product_id, warehouse_id, type, quantity_change, reference_type, reference_id, created_by)
    values (item.product_id, wh_id, 'outbound', -item.shipped_qty, 'outbound_order', p_outbound_order_id, p_shipped_by);
  end loop;

  update outbound_orders set status = 'completed', updated_at = now() where id = p_outbound_order_id;
end;
$$ language plpgsql;

-- Helper: deduct inventory spread across multiple locations
create or replace function deduct_inventory_spread(
  p_product_id uuid, p_warehouse_id uuid, p_qty integer
) returns void as $$
declare
  remaining integer := p_qty;
  loc record;
begin
  for loc in
    select id, quantity from inventory
    where product_id = p_product_id and warehouse_id = p_warehouse_id and quantity > 0
    order by quantity desc
  loop
    if remaining <= 0 then exit; end if;
    if loc.quantity >= remaining then
      update inventory set quantity = quantity - remaining, updated_at = now() where id = loc.id;
      remaining := 0;
    else
      update inventory set quantity = 0, updated_at = now() where id = loc.id;
      remaining := remaining - loc.quantity;
    end if;
  end loop;

  if remaining > 0 then
    raise exception 'Failed to deduct full quantity. Remaining: %', remaining;
  end if;
end;
$$ language plpgsql;

-- Manual inventory adjustment
create or replace function adjust_inventory(
  p_product_id uuid, p_warehouse_id uuid, p_location_id uuid,
  p_adjustment integer, p_adjusted_by uuid
) returns void as $$
begin
  insert into inventory (product_id, warehouse_id, location_id, quantity)
  values (p_product_id, p_warehouse_id, p_location_id, greatest(p_adjustment, 0))
  on conflict (product_id, warehouse_id, location_id)
  do update set quantity = greatest(inventory.quantity + p_adjustment, 0), updated_at = now();

  insert into inventory_transactions (product_id, warehouse_id, type, quantity_change, reference_type, reference_id, created_by)
  values (p_product_id, p_warehouse_id, 'adjustment', p_adjustment, 'manual', gen_random_uuid(), p_adjusted_by);
end;
$$ language plpgsql;

-- Order number generator
create or replace function generate_order_no(p_prefix text)
returns text as $$
declare
  yr text := to_char(now(), 'YYYY');
  seq integer;
begin
  select count(*) + 1 into seq
  from (
    select 1 from inbound_orders where order_no like p_prefix || '-' || yr || '-%'
    union all
    select 1 from outbound_orders where order_no like p_prefix || '-' || yr || '-%'
  ) t;
  return p_prefix || '-' || yr || '-' || lpad(seq::text, 4, '0');
end;
$$ language plpgsql;

-- Indexes
create index idx_inventory_product on inventory(product_id);
create index idx_inventory_warehouse on inventory(warehouse_id);
create index idx_inventory_transactions_product on inventory_transactions(product_id);
create index idx_inventory_transactions_date on inventory_transactions(created_at desc);
create index idx_inbound_orders_status on inbound_orders(status);
create index idx_outbound_orders_status on outbound_orders(status);
create index idx_outbound_orders_warehouse on outbound_orders(warehouse_id);

-- RLS Policies
alter table warehouses enable row level security;
alter table locations enable row level security;
alter table products enable row level security;
alter table inbound_orders enable row level security;
alter table inbound_items enable row level security;
alter table inventory enable row level security;
alter table inventory_transactions enable row level security;
alter table outbound_orders enable row level security;
alter table outbound_items enable row level security;
alter table profiles enable row level security;

-- Admin sees all
create policy "Admins see all warehouses" on warehouses for all using (exists(select 1 from profiles where auth_user_id = auth.uid() and role = 'admin'));
create policy "Admins see all locations" on locations for all using (exists(select 1 from profiles where auth_user_id = auth.uid() and role = 'admin'));
create policy "Admins see all products" on products for all using (exists(select 1 from profiles where auth_user_id = auth.uid() and role = 'admin'));
create policy "Admins see all inbound_orders" on inbound_orders for all using (exists(select 1 from profiles where auth_user_id = auth.uid() and role = 'admin'));
create policy "Admins see all inbound_items" on inbound_items for all using (exists(select 1 from profiles where auth_user_id = auth.uid() and role = 'admin'));
create policy "Admins see all inventory" on inventory for all using (exists(select 1 from profiles where auth_user_id = auth.uid() and role = 'admin'));
create policy "Admins see all transactions" on inventory_transactions for all using (exists(select 1 from profiles where auth_user_id = auth.uid() and role = 'admin'));
create policy "Admins see all outbound_orders" on outbound_orders for all using (exists(select 1 from profiles where auth_user_id = auth.uid() and role = 'admin'));
create policy "Admins see all outbound_items" on outbound_items for all using (exists(select 1 from profiles where auth_user_id = auth.uid() and role = 'admin'));

-- Operators see their warehouse only
create policy "Operators see own warehouse" on warehouses for select using(
  exists(select 1 from profiles where auth_user_id = auth.uid() and (role = 'operator' and warehouse_id = warehouses.id))
);
create policy "Operators see own inventory" on inventory for select using(
  exists(select 1 from profiles where auth_user_id = auth.uid() and (role = 'operator' and warehouse_id = inventory.warehouse_id))
);
create policy "Operators see own inbound" on inbound_orders for select using(
  exists(select 1 from profiles where auth_user_id = auth.uid() and (role = 'operator' and warehouse_id = inbound_orders.warehouse_id))
);
create policy "Operators see own outbound" on outbound_orders for select using(
  exists(select 1 from profiles where auth_user_id = auth.uid() and (role = 'operator' and warehouse_id = outbound_orders.warehouse_id))
);
create policy "Operators see own transactions" on inventory_transactions for select using(
  exists(select 1 from profiles where auth_user_id = auth.uid() and (role = 'operator' and warehouse_id = inventory_transactions.warehouse_id))
);

-- Viewers read only
create policy "Viewers read inventory" on inventory for select using(
  exists(select 1 from profiles where auth_user_id = auth.uid() and role = 'viewer')
);
create policy "Viewers read inbound" on inbound_orders for select using(
  exists(select 1 from profiles where auth_user_id = auth.uid() and role = 'viewer')
);
create policy "Viewers read outbound" on outbound_orders for select using(
  exists(select 1 from profiles where auth_user_id = auth.uid() and role = 'viewer')
);
create policy "Viewers read transactions" on inventory_transactions for select using(
  exists(select 1 from profiles where auth_user_id = auth.uid() and role = 'viewer')
);

-- Admin policy for profiles
create policy "Admins see all profiles" on profiles for all using(
  exists(select 1 from profiles where auth_user_id = auth.uid() and role = 'admin')
);

-- Realtime: enable for tables that need live updates
alter publication supabase_realtime add table inventory_transactions;
alter publication supabase_realtime add table inventory;

-- ============================================================
-- Seed Data
-- ============================================================

insert into warehouses (id, name, location) values
  ('00000000-0000-0000-0000-000000000001', 'Warehouse A', 'Building 1');

insert into locations (id, warehouse_id, code) values
  ('00000000-0000-0000-0000-000000000010', '00000000-0000-0000-0000-000000000001', 'A-01-01'),
  ('00000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000001', 'A-01-02'),
  ('00000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-000000000001', 'A-02-01');

insert into products (id, sku, name, category, unit) values
  ('00000000-0000-0000-0000-000000000100', 'SKU-1001', 'Steel Bolt M8', 'Fasteners', 'pcs'),
  ('00000000-0000-0000-0000-000000000101', 'SKU-2041', 'Bearing 6205', 'Bearings', 'pcs'),
  ('00000000-0000-0000-0000-000000000102', 'SKU-3102', 'Rubber Seal 25mm', 'Seals', 'pcs');

insert into inventory (product_id, warehouse_id, location_id, quantity) values
  ('00000000-0000-0000-0000-000000000100', '00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000010', 500),
  ('00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000011', 3),
  ('00000000-0000-0000-0000-000000000102', '00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000012', 2000);
