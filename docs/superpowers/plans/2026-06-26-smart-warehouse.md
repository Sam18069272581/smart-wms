# Smart Warehouse Management System — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a closed-loop warehouse management prototype (Inbound → Inventory → Outbound) with real-time dashboard on Supabase + React.

**Architecture:** Supabase PostgreSQL with RLS → 4 Edge Functions (inbound, inventory, outbound, dashboard) → React SPA with real-time subscriptions. Business logic in Edge Functions; inventory mutations use DB functions for atomicity.

**Tech Stack:** Supabase (Database, Auth, Edge Functions, Realtime), React 18 + Vite + TypeScript, react-router-dom v6, react-hot-toast

**Design Spec:** `docs/superpowers/specs/2026-06-26-smart-warehouse-design.md`

---

## File Structure

```
project/
├── supabase/
│   ├── migrations/
│   │   └── 20260626000000_initial_schema.sql
│   └── functions/
│       ├── _shared/
│       │   ├── types.ts          # Shared TypeScript interfaces
│       │   ├── db.ts             # Supabase client factory
│       │   └── auth.ts           # JWT verification helper
│       ├── api-outbound/
│       │   └── index.ts          # Outbound CRUD + state machine
│       ├── api-inbound/
│       │   └── index.ts          # Inbound CRUD + receive
│       ├── api-inventory/
│       │   └── index.ts          # Stock query + adjustment
│       └── api-dashboard/
│           └── index.ts          # Aggregated stats + activity feed
├── src/
│   ├── main.tsx                  # React entry point
│   ├── App.tsx                   # Router + layout
│   ├── lib/
│   │   └── supabase.ts           # Supabase client singleton
│   ├── components/
│   │   ├── Layout.tsx            # Sidebar + top bar shell
│   │   ├── Sidebar.tsx           # Navigation links
│   │   ├── StatusBadge.tsx       # Color-coded status pill
│   │   └── StatCard.tsx          # Dashboard metric card
│   ├── pages/
│   │   ├── Dashboard.tsx         # Stats + activity feed
│   │   ├── Outbound.tsx          # Outbound order list + create
│   │   ├── Inbound.tsx           # Inbound order list + create
│   │   └── Inventory.tsx         # Stock browser table
│   └── hooks/
│       ├── useRealtime.ts        # Supabase Realtime subscription hook
│       └── useApi.ts             # Authenticated fetch wrapper
├── package.json
├── tsconfig.json
├── tsconfig.node.json
├── vite.config.ts
└── index.html
```

---

### Task 1: Supabase Project & Environment Setup

**Files:**
- Create: `package.json`
- Create: `.env`
- Create: `supabase/config.toml` (optional, for local dev)

- [ ] **Step 1: Create Supabase project**

Use the Supabase MCP tool `create_project`. Confirm cost first with `get_cost`, then `confirm_cost`, then create. Choose region closest to you.

If you already have a Supabase project, obtain its project_id via `list_projects`. Record the project_id — it's needed for all subsequent Supabase commands.

- [ ] **Step 2: Get project credentials**

Use MCP tools:
- `get_project_url` → save as `VITE_SUPABASE_URL`
- `get_publishable_keys` → save publishable key as `VITE_SUPABASE_ANON_KEY`

- [ ] **Step 3: Write .env file**

```
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<publishable-key>
```

- [ ] **Step 4: Write package.json**

```json
{
  "name": "smart-wms",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc && vite build",
    "preview": "vite preview",
    "test": "vitest run",
    "test:watch": "vitest"
  },
  "dependencies": {
    "@supabase/supabase-js": "^2.39.0",
    "react": "^18.2.0",
    "react-dom": "^18.2.0",
    "react-hot-toast": "^2.4.1",
    "react-router-dom": "^6.21.0"
  },
  "devDependencies": {
    "@testing-library/jest-dom": "^6.1.0",
    "@testing-library/react": "^14.1.0",
    "@types/react": "^18.2.0",
    "@types/react-dom": "^18.2.0",
    "@vitejs/plugin-react": "^4.2.0",
    "jsdom": "^23.0.0",
    "typescript": "^5.3.0",
    "vite": "^5.0.0",
    "vitest": "^1.1.0"
  }
}
```

- [ ] **Step 5: Install dependencies**

```bash
npm install
```

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json .env
git commit -m "chore: scaffold project with Vite + React + Supabase dependencies"
```

---

### Task 2: Database Schema Migration

**Files:**
- Create: `supabase/migrations/20260626000000_initial_schema.sql`

- [ ] **Step 1: Write migration file**

Write `supabase/migrations/20260626000000_initial_schema.sql`:

```sql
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

-- ── Database Functions for Atomic Inventory Mutations ──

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
    -- Upsert inventory
    insert into inventory (product_id, warehouse_id, location_id, quantity)
    values (item.product_id, wh_id, item.location_id, item.received_qty)
    on conflict (product_id, warehouse_id, location_id)
    do update set quantity = inventory.quantity + item.received_qty, updated_at = now();

    -- Log transaction
    insert into inventory_transactions (product_id, warehouse_id, type, quantity_change, reference_type, reference_id, created_by)
    values (item.product_id, wh_id, 'inbound', item.received_qty, 'inbound_order', p_inbound_order_id, p_received_by);
  end loop;

  update inbound_orders set status = 'completed', updated_at = now() where id = p_inbound_order_id;
end;
$$ language plpgsql;

-- Ship outbound items: check stock, deduct inventory, log transactions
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
    -- Check stock (sum across all locations in warehouse)
    select coalesce(sum(quantity), 0) into current_stock
    from inventory
    where product_id = item.product_id and warehouse_id = wh_id;

    if current_stock < item.shipped_qty then
      raise exception 'Insufficient stock for product %. Available: %, requested: %',
        item.product_id, current_stock, item.shipped_qty;
    end if;

    -- Deduct from inventory (FIFO-like: deduct from location with most stock first)
    -- Simplified: deduct from first location with enough stock
    update inventory
    set quantity = quantity - item.shipped_qty, updated_at = now()
    where id = (
      select id from inventory
      where product_id = item.product_id and warehouse_id = wh_id and quantity >= item.shipped_qty
      order by quantity desc limit 1
    );

    if not found then
      -- Spread across multiple locations if no single location has enough
      perform deduct_inventory_spread(item.product_id, wh_id, item.shipped_qty);
    end if;

    -- Log transaction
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
create policy "Admins see all" on warehouses for all using (exists(select 1 from profiles where auth_user_id = auth.uid() and role = 'admin'));
create policy "Admins see all" on locations for all using (exists(select 1 from profiles where auth_user_id = auth.uid() and role = 'admin'));
create policy "Admins see all" on products for all using (exists(select 1 from profiles where auth_user_id = auth.uid() and role = 'admin'));
create policy "Admins see all" on inbound_orders for all using (exists(select 1 from profiles where auth_user_id = auth.uid() and role = 'admin'));
create policy "Admins see all" on inbound_items for all using (exists(select 1 from profiles where auth_user_id = auth.uid() and role = 'admin'));
create policy "Admins see all" on inventory for all using (exists(select 1 from profiles where auth_user_id = auth.uid() and role = 'admin'));
create policy "Admins see all" on inventory_transactions for all using (exists(select 1 from profiles where auth_user_id = auth.uid() and role = 'admin'));
create policy "Admins see all" on outbound_orders for all using (exists(select 1 from profiles where auth_user_id = auth.uid() and role = 'admin'));
create policy "Admins see all" on outbound_items for all using (exists(select 1 from profiles where auth_user_id = auth.uid() and role = 'admin'));

-- Operators see their warehouse only
create policy "Operators see own warehouse" on warehouses for select using(
  exists(select 1 from profiles where auth_user_id = auth.uid() and (role = 'operator' and warehouse_id = warehouses.id))
);
create policy "Operators see own warehouse" on inventory for select using(
  exists(select 1 from profiles where auth_user_id = auth.uid() and (role = 'operator' and warehouse_id = inventory.warehouse_id))
);
create policy "Operators see own warehouse" on inbound_orders for select using(
  exists(select 1 from profiles where auth_user_id = auth.uid() and (role = 'operator' and warehouse_id = inbound_orders.warehouse_id))
);
create policy "Operators see own warehouse" on outbound_orders for select using(
  exists(select 1 from profiles where auth_user_id = auth.uid() and (role = 'operator' and warehouse_id = outbound_orders.warehouse_id))
);
create policy "Operators see own warehouse" on inventory_transactions for select using(
  exists(select 1 from profiles where auth_user_id = auth.uid() and (role = 'operator' and warehouse_id = inventory_transactions.warehouse_id))
);

-- Viewers can only read
create policy "Viewers read only" on inventory for select using(
  exists(select 1 from profiles where auth_user_id = auth.uid() and role = 'viewer')
);
create policy "Viewers read only" on inbound_orders for select using(
  exists(select 1 from profiles where auth_user_id = auth.uid() and role = 'viewer')
);
create policy "Viewers read only" on outbound_orders for select using(
  exists(select 1 from profiles where auth_user_id = auth.uid() and role = 'viewer')
);
create policy "Viewers read only" on inventory_transactions for select using(
  exists(select 1 from profiles where auth_user_id = auth.uid() and role = 'viewer')
);

-- Realtime: enable for tables that need live updates
alter publication supabase_realtime add table inventory_transactions;
alter publication supabase_realtime add table inventory;
```

- [ ] **Step 2: Apply migration to Supabase**

Use MCP tool `apply_migration` with:
- project_id: `<your-project-id>`
- name: `initial_schema`
- query: (contents of the migration file above)

- [ ] **Step 3: Seed test data**

Use MCP tool `execute_sql` to insert sample data:

```sql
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
```

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/
git commit -m "feat: add initial database schema with RLS and atomic inventory functions"
```

---

### Task 3: Shared Edge Function Utilities

**Files:**
- Create: `supabase/functions/_shared/types.ts`
- Create: `supabase/functions/_shared/db.ts`
- Create: `supabase/functions/_shared/auth.ts`

- [ ] **Step 1: Write shared types**

Write `supabase/functions/_shared/types.ts`:

```typescript
export interface ApiResponse<T = unknown> {
  data: T | null;
  error: string | null;
  pagination?: {
    page: number;
    pageSize: number;
    total: number;
  };
}

export interface JwtPayload {
  sub: string;
  email: string;
  role: 'admin' | 'operator' | 'viewer';
  warehouse_id: string | null;
}

export type OrderStatus =
  | 'draft' | 'pending' | 'picking' | 'receiving'
  | 'shipped' | 'completed' | 'cancelled';

export interface OutboundOrder {
  id: string;
  order_no: string;
  warehouse_id: string;
  customer_name: string;
  status: OrderStatus;
  notes: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface OutboundItem {
  id: string;
  outbound_order_id: string;
  product_id: string;
  requested_qty: number;
  picked_qty: number;
  shipped_qty: number;
}

export interface InboundOrder {
  id: string;
  order_no: string;
  warehouse_id: string;
  status: OrderStatus;
  notes: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface InboundItem {
  id: string;
  inbound_order_id: string;
  product_id: string;
  expected_qty: number;
  received_qty: number;
  location_id: string | null;
}

export interface InventoryRecord {
  id: string;
  product_id: string;
  warehouse_id: string;
  location_id: string;
  quantity: number;
  updated_at: string;
  product?: { sku: string; name: string; unit: string };
  location?: { code: string };
}

export interface InventoryTransaction {
  id: string;
  product_id: string;
  warehouse_id: string;
  type: 'inbound' | 'outbound' | 'adjustment';
  quantity_change: number;
  reference_type: string;
  reference_id: string;
  created_at: string;
  created_by: string;
}

export interface DashboardStats {
  total_skus: number;
  inbound_today: number;
  outbound_today: number;
  pending_orders: number;
  low_stock_count: number;
}
```

- [ ] **Step 2: Write DB client helper**

Write `supabase/functions/_shared/db.ts`:

```typescript
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.0';

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const supabaseServiceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

export function getDb() {
  return createClient(supabaseUrl, supabaseServiceRoleKey);
}
```

- [ ] **Step 3: Write auth helper**

Write `supabase/functions/_shared/auth.ts`:

```typescript
import { JwtPayload } from './types.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;

export async function authenticate(req: Request): Promise<JwtPayload> {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    throw new AuthError('Missing or invalid Authorization header');
  }

  const token = authHeader.slice(7);

  // Verify JWT with Supabase
  const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { Authorization: `Bearer ${token}`, apikey: Deno.env.get('SUPABASE_ANON_KEY')! },
  });

  if (!res.ok) {
    throw new AuthError('Invalid or expired token');
  }

  const { id, email, user_metadata } = await res.json();

  // Fetch profile for role + warehouse
  const { getDb } = await import('./db.ts');
  const db = getDb();
  const { data: profile } = await db
    .from('profiles')
    .select('role, warehouse_id')
    .eq('auth_user_id', id)
    .single();

  if (!profile) {
    throw new AuthError('User profile not found');
  }

  return { sub: id, email, role: profile.role, warehouse_id: profile.warehouse_id };
}

export function requireRole(user: JwtPayload, ...roles: string[]): void {
  if (!roles.includes(user.role)) {
    throw new ForbiddenError(`Required role: ${roles.join(' or ')}, got: ${user.role}`);
  }
}

export class AuthError extends Error {
  status = 401;
  constructor(message: string) {
    super(message);
    this.name = 'AuthError';
  }
}

export class ForbiddenError extends Error {
  status = 403;
  constructor(message: string) {
    super(message);
    this.name = 'ForbiddenError';
  }
}
```

- [ ] **Step 4: Commit**

```bash
git add supabase/functions/_shared/
git commit -m "feat: add shared Edge Function utilities (types, db, auth)"
```

---

### Task 4: Outbound Edge Function (Priority)

**Files:**
- Create: `supabase/functions/api-outbound/index.ts`

- [ ] **Step 1: Write the outbound Edge Function**

Write `supabase/functions/api-outbound/index.ts`:

```typescript
import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { getDb } from '../_shared/db.ts';
import { authenticate, requireRole } from '../_shared/auth.ts';
import { ApiResponse, JwtPayload } from '../_shared/types.ts';

serve(async (req: Request) => {
  const url = new URL(req.url);
  const path = url.pathname.replace('/api/outbound', '');

  try {
    const user = await authenticate(req);

    // Route matching
    if (req.method === 'GET' && path === '/orders') {
      return listOrders(req, user);
    }
    if (req.method === 'POST' && path === '/orders') {
      return createOrder(req, user);
    }
    const detailMatch = path.match(/^\/orders\/([^\/]+)\/(pick|ship|cancel)$/);
    if (detailMatch && req.method === 'POST') {
      const [, id, action] = detailMatch;
      if (action === 'pick') return pickOrder(id, user);
      if (action === 'ship') return shipOrder(id, user);
      if (action === 'cancel') return cancelOrder(id, user);
    }
    if (path.match(/^\/orders\/([^\/]+)$/)) {
      const id = path.split('/')[2];
      if (req.method === 'GET') return getOrder(id, user);
      if (req.method === 'PUT') return updateOrder(id, req, user);
    }

    return json({ data: null, error: 'Not found' }, 404);
  } catch (e: any) {
    const status = e.status || 500;
    return json({ data: null, error: e.message || 'Internal error' }, status);
  }
});

// ── Handlers ──

async function listOrders(req: Request, user: JwtPayload) {
  const url = new URL(req.url);
  const page = parseInt(url.searchParams.get('page') || '1');
  const pageSize = parseInt(url.searchParams.get('pageSize') || '20');
  const status = url.searchParams.get('status');
  const search = url.searchParams.get('search');

  const db = getDb();
  let query = db.from('outbound_orders').select('*', { count: 'exact' });

  if (status) query = query.eq('status', status);
  if (search) query = query.ilike('order_no', `%${search}%`);
  // Enforce warehouse scope for operators
  if (user.role === 'operator' && user.warehouse_id) {
    query = query.eq('warehouse_id', user.warehouse_id);
  }

  const from = (page - 1) * pageSize;
  const { data, count, error } = await query.range(from, from + pageSize - 1).order('created_at', { ascending: false });

  if (error) throw error;
  return json({ data, error: null, pagination: { page, pageSize, total: count || 0 } });
}

async function createOrder(req: Request, user: JwtPayload) {
  requireRole(user, 'admin', 'operator');
  const body = await req.json();
  const { warehouse_id, customer_name, items, notes } = body;

  if (!warehouse_id || !customer_name || !items?.length) {
    return json({ data: null, error: 'warehouse_id, customer_name, and items are required' }, 422);
  }

  // Validate each item
  for (const item of items) {
    if (!item.product_id || !item.requested_qty || item.requested_qty <= 0) {
      return json({ data: null, error: 'Each item needs product_id and positive requested_qty' }, 422);
    }
  }

  const db = getDb();

  // Generate order number
  const { data: orderNo } = await db.rpc('generate_order_no', { p_prefix: 'OUT' });
  const orderNoStr = orderNo as string;

  // Create order
  const { data: order, error: orderErr } = await db
    .from('outbound_orders')
    .insert({
      order_no: orderNoStr,
      warehouse_id,
      customer_name,
      notes,
      created_by: user.sub,
      status: 'draft',
    })
    .select()
    .single();

  if (orderErr) throw orderErr;

  // Create items
  const orderItems = items.map((i: any) => ({
    outbound_order_id: order.id,
    product_id: i.product_id,
    requested_qty: i.requested_qty,
  }));

  const { error: itemsErr } = await db.from('outbound_items').insert(orderItems);
  if (itemsErr) throw itemsErr;

  return json({ data: order, error: null }, 201);
}

async function getOrder(id: string, user: JwtPayload) {
  const db = getDb();
  const { data: order, error } = await db
    .from('outbound_orders')
    .select('*')
    .eq('id', id)
    .single();

  if (error) return json({ data: null, error: 'Order not found' }, 404);

  const { data: items } = await db
    .from('outbound_items')
    .select('*, product:products(sku, name, unit)')
    .eq('outbound_order_id', id);

  return json({ data: { ...order, items: items || [] }, error: null });
}

async function updateOrder(id: string, req: Request, user: JwtPayload) {
  requireRole(user, 'admin', 'operator');
  const db = getDb();

  const { data: existing } = await db.from('outbound_orders').select('status').eq('id', id).single();
  if (!existing) return json({ data: null, error: 'Not found' }, 404);
  if (existing.status !== 'draft') {
    return json({ data: null, error: 'Only draft orders can be updated' }, 409);
  }

  const body = await req.json();
  const { customer_name, items, notes } = body;

  const updates: any = { updated_at: new Date().toISOString() };
  if (customer_name !== undefined) updates.customer_name = customer_name;
  if (notes !== undefined) updates.notes = notes;

  const { data: order, error } = await db
    .from('outbound_orders')
    .update(updates)
    .eq('id', id)
    .select()
    .single();

  if (error) throw error;

  // Update items if provided (delete + re-insert)
  if (items) {
    await db.from('outbound_items').delete().eq('outbound_order_id', id);
    const newItems = items.map((i: any) => ({
      outbound_order_id: id,
      product_id: i.product_id,
      requested_qty: i.requested_qty,
    }));
    await db.from('outbound_items').insert(newItems);
  }

  return json({ data: order, error: null });
}

async function pickOrder(id: string, user: JwtPayload) {
  requireRole(user, 'admin', 'operator');
  const db = getDb();

  const { data: order } = await db.from('outbound_orders').select('status').eq('id', id).single();
  if (!order) return json({ data: null, error: 'Not found' }, 404);
  if (order.status !== 'pending') {
    return json({ data: null, error: 'Only pending orders can be picked' }, 409);
  }

  const { data: updated, error } = await db
    .from('outbound_orders')
    .update({ status: 'picking', updated_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single();

  if (error) throw error;
  return json({ data: updated, error: null });
}

async function shipOrder(id: string, user: JwtPayload) {
  requireRole(user, 'admin', 'operator');
  const db = getDb();

  const { data: order } = await db.from('outbound_orders').select('status').eq('id', id).single();
  if (!order) return json({ data: null, error: 'Not found' }, 404);
  if (order.status !== 'picking') {
    return json({ data: null, error: 'Only orders in picking status can be shipped' }, 409);
  }

  // Copy requested_qty to shipped_qty for all items
  const { data: items } = await db.from('outbound_items').select('*').eq('outbound_order_id', id);
  if (!items?.length) {
    return json({ data: null, error: 'Order has no items' }, 422);
  }

  for (const item of items) {
    await db.from('outbound_items')
      .update({ picked_qty: item.requested_qty, shipped_qty: item.requested_qty })
      .eq('id', item.id);
  }

  // Use DB function for atomic stock deduction
  const { error: shipErr } = await db.rpc('ship_outbound', {
    p_outbound_order_id: id,
    p_shipped_by: user.sub,
  });

  if (shipErr) {
    return json({ data: null, error: shipErr.message }, 409);
  }

  const { data: updated } = await db.from('outbound_orders').select('*').eq('id', id).single();
  return json({ data: updated, error: null });
}

async function cancelOrder(id: string, user: JwtPayload) {
  requireRole(user, 'admin', 'operator');
  const db = getDb();

  const { data: order } = await db.from('outbound_orders').select('status').eq('id', id).single();
  if (!order) return json({ data: null, error: 'Not found' }, 404);
  if (!['draft', 'pending'].includes(order.status)) {
    return json({ data: null, error: 'Only draft or pending orders can be cancelled' }, 409);
  }

  const { data: updated, error } = await db
    .from('outbound_orders')
    .update({ status: 'cancelled', updated_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single();

  if (error) throw error;
  return json({ data: updated, error: null });
}

// ── Helpers ──

function json(body: ApiResponse, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
```

- [ ] **Step 2: Deploy the outbound Edge Function**

Use MCP tool `deploy_edge_function`:
- project_id: `<your-project-id>`
- name: `api-outbound`
- entrypoint_path: `index.ts`
- verify_jwt: false (auth handled in function)
- files: include `index.ts`, `../_shared/types.ts`, `../_shared/db.ts`, `../_shared/auth.ts`

Alternatively, use Supabase CLI:
```bash
cd supabase/functions/api-outbound
supabase functions deploy api-outbound --project-ref <project-ref>
```

- [ ] **Step 3: Test endpoints**

```bash
# Create outbound order
curl -X POST https://<project-ref>.supabase.co/functions/v1/api-outbound/orders \
  -H "Authorization: Bearer <jwt>" \
  -H "Content-Type: application/json" \
  -d '{"warehouse_id":"00000000-0000-0000-0000-000000000001","customer_name":"Test Corp","items":[{"product_id":"00000000-0000-0000-0000-000000000100","requested_qty":5}]}'
```

Expected: 201 with `{ data: { id: ..., order_no: "OUT-2026-0001", status: "draft" }, error: null }`

- [ ] **Step 4: Commit**

```bash
git add supabase/functions/api-outbound/
git commit -m "feat: add outbound Edge Function with full lifecycle"
```

---

### Task 5: Inbound & Inventory & Dashboard Edge Functions

**Files:**
- Create: `supabase/functions/api-inbound/index.ts`
- Create: `supabase/functions/api-inventory/index.ts`
- Create: `supabase/functions/api-dashboard/index.ts`

These three functions follow the same pattern as api-outbound. Write each, deploy with MCP `deploy_edge_function`, test, and commit individually.

- [ ] **Step 1: Write api-inbound/index.ts**

```typescript
import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { getDb } from '../_shared/db.ts';
import { authenticate, requireRole } from '../_shared/auth.ts';
import { ApiResponse, JwtPayload } from '../_shared/types.ts';

serve(async (req: Request) => {
  const url = new URL(req.url);
  const path = url.pathname.replace('/api/inbound', '');

  try {
    const user = await authenticate(req);

    if (req.method === 'GET' && path === '/orders') {
      return listOrders(req, user);
    }
    if (req.method === 'POST' && path === '/orders') {
      return createOrder(req, user);
    }
    if (req.method === 'POST' && path.match(/^\/orders\/([^\/]+)\/receive$/)) {
      const id = path.split('/')[2];
      return receiveOrder(id, req, user);
    }
    if (path.match(/^\/orders\/([^\/]+)$/)) {
      const id = path.split('/')[2];
      if (req.method === 'GET') return getOrder(id, user);
      if (req.method === 'PUT') return updateOrder(id, req, user);
    }

    return json({ data: null, error: 'Not found' }, 404);
  } catch (e: any) {
    const status = e.status || 500;
    return json({ data: null, error: e.message || 'Internal error' }, status);
  }
});

async function listOrders(req: Request, user: JwtPayload) {
  const url = new URL(req.url);
  const page = parseInt(url.searchParams.get('page') || '1');
  const pageSize = parseInt(url.searchParams.get('pageSize') || '20');
  const status = url.searchParams.get('status');

  const db = getDb();
  let query = db.from('inbound_orders').select('*', { count: 'exact' });
  if (status) query = query.eq('status', status);
  if (user.role === 'operator' && user.warehouse_id) {
    query = query.eq('warehouse_id', user.warehouse_id);
  }

  const from = (page - 1) * pageSize;
  const { data, count, error } = await query.range(from, from + pageSize - 1).order('created_at', { ascending: false });
  if (error) throw error;
  return json({ data, error: null, pagination: { page, pageSize, total: count || 0 } });
}

async function createOrder(req: Request, user: JwtPayload) {
  requireRole(user, 'admin', 'operator');
  const body = await req.json();
  const { warehouse_id, items, notes } = body;
  if (!warehouse_id || !items?.length) {
    return json({ data: null, error: 'warehouse_id and items are required' }, 422);
  }

  const db = getDb();
  const { data: orderNo } = await db.rpc('generate_order_no', { p_prefix: 'IN' });

  const { data: order, error: orderErr } = await db
    .from('inbound_orders')
    .insert({ order_no: orderNo as string, warehouse_id, notes, created_by: user.sub, status: 'draft' })
    .select().single();
  if (orderErr) throw orderErr;

  const orderItems = items.map((i: any) => ({
    inbound_order_id: order.id,
    product_id: i.product_id,
    expected_qty: i.expected_qty,
    location_id: i.location_id || null,
  }));
  const { error: itemsErr } = await db.from('inbound_items').insert(orderItems);
  if (itemsErr) throw itemsErr;

  return json({ data: order, error: null }, 201);
}

async function getOrder(id: string, user: JwtPayload) {
  const db = getDb();
  const { data: order, error } = await db.from('inbound_orders').select('*').eq('id', id).single();
  if (error) return json({ data: null, error: 'Not found' }, 404);
  const { data: items } = await db
    .from('inbound_items')
    .select('*, product:products(sku, name, unit), location:locations(code)')
    .eq('inbound_order_id', id);
  return json({ data: { ...order, items: items || [] }, error: null });
}

async function updateOrder(id: string, req: Request, user: JwtPayload) {
  requireRole(user, 'admin', 'operator');
  const db = getDb();
  const { data: existing } = await db.from('inbound_orders').select('status').eq('id', id).single();
  if (!existing) return json({ data: null, error: 'Not found' }, 404);
  if (existing.status !== 'draft') {
    return json({ data: null, error: 'Only draft orders can be updated' }, 409);
  }

  const body = await req.json();
  const { items, notes } = body;
  const updates: any = { updated_at: new Date().toISOString() };
  if (notes !== undefined) updates.notes = notes;
  // Move to pending if items are set
  if (items) updates.status = 'pending';

  const { data: order, error } = await db
    .from('inbound_orders').update(updates).eq('id', id).select().single();
  if (error) throw error;

  if (items) {
    await db.from('inbound_items').delete().eq('inbound_order_id', id);
    const newItems = items.map((i: any) => ({
      inbound_order_id: id, product_id: i.product_id,
      expected_qty: i.expected_qty, location_id: i.location_id || null,
    }));
    await db.from('inbound_items').insert(newItems);
  }
  return json({ data: order, error: null });
}

async function receiveOrder(id: string, req: Request, user: JwtPayload) {
  requireRole(user, 'admin', 'operator');
  const db = getDb();

  const { data: order } = await db.from('inbound_orders').select('status').eq('id', id).single();
  if (!order) return json({ data: null, error: 'Not found' }, 404);
  if (order.status !== 'pending') {
    return json({ data: null, error: 'Only pending orders can be received' }, 409);
  }

  const body = await req.json();
  const { items } = body; // { id, received_qty }[]

  if (!items?.length) {
    return json({ data: null, error: 'items with received quantities required' }, 422);
  }

  // Update received quantities
  for (const item of items) {
    await db.from('inbound_items').update({ received_qty: item.received_qty }).eq('id', item.id);
  }

  // Mark receiving
  await db.from('inbound_orders')
    .update({ status: 'receiving', updated_at: new Date().toISOString() })
    .eq('id', id);

  // Call DB function for atomic inventory update
  const { error: receiveErr } = await db.rpc('receive_inbound', {
    p_inbound_order_id: id,
    p_received_by: user.sub,
  });

  if (receiveErr) {
    return json({ data: null, error: receiveErr.message }, 409);
  }

  const { data: updated } = await db.from('inbound_orders').select('*').eq('id', id).single();
  return json({ data: updated, error: null });
}

function json(body: ApiResponse, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}
```

- [ ] **Step 2: Deploy api-inbound**

Use MCP `deploy_edge_function` with name `api-inbound`.

- [ ] **Step 3: Write api-inventory/index.ts**

```typescript
import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { getDb } from '../_shared/db.ts';
import { authenticate, requireRole } from '../_shared/auth.ts';
import { ApiResponse, JwtPayload } from '../_shared/types.ts';

serve(async (req: Request) => {
  const url = new URL(req.url);
  const path = url.pathname.replace('/api/inventory', '');

  try {
    const user = await authenticate(req);

    if (req.method === 'GET' && path === '') {
      return queryInventory(req, user);
    }
    if (req.method === 'GET' && path === '/transactions') {
      return getTransactions(req, user);
    }
    if (req.method === 'POST' && path === '/adjust') {
      return adjustInventory(req, user);
    }

    return json({ data: null, error: 'Not found' }, 404);
  } catch (e: any) {
    const status = e.status || 500;
    return json({ data: null, error: e.message || 'Internal error' }, status);
  }
});

async function queryInventory(req: Request, user: JwtPayload) {
  const url = new URL(req.url);
  const page = parseInt(url.searchParams.get('page') || '1');
  const pageSize = parseInt(url.searchParams.get('pageSize') || '50');
  const search = url.searchParams.get('search');
  const lowStock = url.searchParams.get('lowStock') === 'true';
  const productId = url.searchParams.get('product_id');
  const warehouseId = url.searchParams.get('warehouse_id');

  const db = getDb();
  let query = db.from('inventory')
    .select('*, product:products(sku, name, unit), location:locations(code)', { count: 'exact' });

  if (user.role === 'operator' && user.warehouse_id) {
    query = query.eq('warehouse_id', user.warehouse_id);
  }
  if (warehouseId) query = query.eq('warehouse_id', warehouseId);
  if (productId) query = query.eq('product_id', productId);
  if (lowStock) query = query.lte('quantity', 10);
  if (search) {
    query = query.or(`product.sku.ilike.%${search}%,product.name.ilike.%${search}%`);
  }

  const from = (page - 1) * pageSize;
  const { data, count, error } = await query.range(from, from + pageSize - 1).order('quantity', { ascending: true });

  if (error) throw error;
  return json({ data, error: null, pagination: { page, pageSize, total: count || 0 } });
}

async function getTransactions(req: Request, user: JwtPayload) {
  const url = new URL(req.url);
  const page = parseInt(url.searchParams.get('page') || '1');
  const pageSize = parseInt(url.searchParams.get('pageSize') || '20');
  const type = url.searchParams.get('type');
  const productId = url.searchParams.get('product_id');

  const db = getDb();
  let query = db.from('inventory_transactions')
    .select('*, product:products(sku, name)', { count: 'exact' });

  if (user.role === 'operator' && user.warehouse_id) {
    query = query.eq('warehouse_id', user.warehouse_id);
  }
  if (type) query = query.eq('type', type);
  if (productId) query = query.eq('product_id', productId);

  const from = (page - 1) * pageSize;
  const { data, count, error } = await query.range(from, from + pageSize - 1).order('created_at', { ascending: false });

  if (error) throw error;
  return json({ data, error: null, pagination: { page, pageSize, total: count || 0 } });
}

async function adjustInventory(req: Request, user: JwtPayload) {
  requireRole(user, 'admin', 'operator');
  const body = await req.json();
  const { product_id, warehouse_id, location_id, adjustment } = body;

  if (!product_id || !warehouse_id || !location_id || !adjustment || adjustment === 0) {
    return json({ data: null, error: 'product_id, warehouse_id, location_id, and non-zero adjustment required' }, 422);
  }

  const db = getDb();
  const { error } = await db.rpc('adjust_inventory', {
    p_product_id: product_id,
    p_warehouse_id: warehouse_id,
    p_location_id: location_id,
    p_adjustment: adjustment,
    p_adjusted_by: user.sub,
  });

  if (error) throw error;
  return json({ data: { success: true }, error: null });
}

function json(body: ApiResponse, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}
```

- [ ] **Step 4: Deploy api-inventory**

Use MCP `deploy_edge_function` with name `api-inventory`.

- [ ] **Step 5: Write api-dashboard/index.ts**

```typescript
import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { getDb } from '../_shared/db.ts';
import { authenticate } from '../_shared/auth.ts';
import { ApiResponse, JwtPayload } from '../_shared/types.ts';

serve(async (req: Request) => {
  const url = new URL(req.url);
  const path = url.pathname.replace('/api/dashboard', '');

  try {
    const user = await authenticate(req);

    if (req.method === 'GET' && path === '/stats') {
      return getStats(user);
    }
    if (req.method === 'GET' && path === '/activities') {
      return getActivities(user);
    }

    return json({ data: null, error: 'Not found' }, 404);
  } catch (e: any) {
    const status = e.status || 500;
    return json({ data: null, error: e.message || 'Internal error' }, status);
  }
});

async function getStats(user: JwtPayload) {
  const db = getDb();
  const today = new Date().toISOString().slice(0, 10);

  let warehouseFilter = {};
  if (user.role === 'operator' && user.warehouse_id) {
    warehouseFilter = { warehouse_id: user.warehouse_id };
  }

  // Parallel queries
  const [skuResult, inboundResult, outboundResult, pendingResult, lowStockResult] = await Promise.all([
    db.from('products').select('*', { count: 'exact', head: true }),
    db.from('inventory_transactions').select('*', { count: 'exact', head: true })
      .eq('type', 'inbound').gte('created_at', today),
    db.from('inventory_transactions').select('*', { count: 'exact', head: true })
      .eq('type', 'outbound').gte('created_at', today),
    db.from('outbound_orders').select('*', { count: 'exact', head: true })
      .in('status', ['draft', 'pending', 'picking']),
    db.from('inventory').select('*', { count: 'exact', head: true }).lte('quantity', 10),
  ]);

  return json({
    data: {
      total_skus: skuResult.count || 0,
      inbound_today: inboundResult.count || 0,
      outbound_today: outboundResult.count || 0,
      pending_orders: pendingResult.count || 0,
      low_stock_count: lowStockResult.count || 0,
    },
    error: null,
  });
}

async function getActivities(user: JwtPayload) {
  const db = getDb();
  let query = db.from('inventory_transactions')
    .select('*, product:products(sku, name)');

  if (user.role === 'operator' && user.warehouse_id) {
    query = query.eq('warehouse_id', user.warehouse_id);
  }

  const { data, error } = await query.order('created_at', { ascending: false }).limit(20);
  if (error) throw error;
  return json({ data, error: null });
}

function json(body: ApiResponse, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}
```

- [ ] **Step 6: Deploy api-dashboard**

Use MCP `deploy_edge_function` with name `api-dashboard`.

- [ ] **Step 7: Commit**

```bash
git add supabase/functions/api-inbound/ supabase/functions/api-inventory/ supabase/functions/api-dashboard/
git commit -m "feat: add inbound, inventory, and dashboard Edge Functions"
```

---

### Task 6: React App Scaffolding

**Files:**
- Create: `index.html`
- Create: `vite.config.ts`
- Create: `tsconfig.json`
- Create: `tsconfig.node.json`
- Create: `src/main.tsx`
- Create: `src/App.tsx`
- Create: `src/lib/supabase.ts`
- Create: `src/hooks/useApi.ts`
- Create: `src/hooks/useRealtime.ts`

- [ ] **Step 1: Write Vite + TypeScript config files**

Write `index.html`:
```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>SmartWMS</title>
</head>
<body>
  <div id="root"></div>
  <script type="module" src="/src/main.tsx"></script>
</body>
</html>
```

Write `vite.config.ts`:
```typescript
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: [],
  },
});
```

Write `tsconfig.json`:
```json
{
  "compilerOptions": {
    "target": "ES2020",
    "useDefineForClassFields": true,
    "lib": ["ES2020", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "skipLibCheck": true,
    "moduleResolution": "bundler",
    "allowImportingTsExtensions": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "noEmit": true,
    "jsx": "react-jsx",
    "strict": true,
    "noUnusedLocals": false,
    "noUnusedParameters": false,
    "noFallthroughCasesInSwitch": true
  },
  "include": ["src"],
  "references": [{ "path": "./tsconfig.node.json" }]
}
```

Write `tsconfig.node.json`:
```json
{
  "compilerOptions": {
    "composite": true,
    "skipLibCheck": true,
    "module": "ESNext",
    "moduleResolution": "bundler",
    "allowSyntheticDefaultImports": true
  },
  "include": ["vite.config.ts"]
}
```

- [ ] **Step 2: Write Supabase client singleton**

Write `src/lib/supabase.ts`:
```typescript
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY environment variables');
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey);
```

- [ ] **Step 3: Write API hook**

Write `src/hooks/useApi.ts`:
```typescript
import { supabase } from '../lib/supabase';

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit = {}
): Promise<{ data: T | null; error: string | null }> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) {
    return { data: null, error: 'Not authenticated' };
  }

  const baseUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1`;
  const res = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      'Authorization': `Bearer ${session.access_token}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });

  const json = await res.json();
  return json;
}

export async function apiGet<T = unknown>(path: string): Promise<{ data: T | null; error: string | null }> {
  return apiFetch<T>(path);
}

export async function apiPost<T = unknown>(path: string, body: unknown): Promise<{ data: T | null; error: string | null }> {
  return apiFetch<T>(path, { method: 'POST', body: JSON.stringify(body) });
}
```

- [ ] **Step 4: Write Realtime hook**

Write `src/hooks/useRealtime.ts`:
```typescript
import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { RealtimeChannel } from '@supabase/supabase-js';

export function useRealtime<T = any>(
  table: string,
  filter: string | undefined,
  callback: (payload: T) => void
) {
  const [status, setStatus] = useState<'connected' | 'reconnecting' | 'disconnected'>('disconnected');

  useEffect(() => {
    let channel: RealtimeChannel;

    function subscribe() {
      channel = supabase
        .channel(`${table}-changes`)
        .on(
          'postgres_changes' as any,
          { event: '*', schema: 'public', table, filter },
          (payload: any) => callback(payload as T)
        )
        .subscribe((s) => {
          setStatus(s === 'SUBSCRIBED' ? 'connected' : 'reconnecting');
        });
    }

    subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [table, filter]);

  return status;
}
```

- [ ] **Step 5: Write App.tsx and main.tsx**

Write `src/main.tsx`:
```typescript
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
```

Write `src/App.tsx`:
```typescript
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { Layout } from './components/Layout';
import { Dashboard } from './pages/Dashboard';
import { Outbound } from './pages/Outbound';
import { Inbound } from './pages/Inbound';
import { Inventory } from './pages/Inventory';

export default function App() {
  return (
    <BrowserRouter>
      <Toaster position="top-right" />
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<Dashboard />} />
          <Route path="/outbound" element={<Outbound />} />
          <Route path="/inbound" element={<Inbound />} />
          <Route path="/inventory" element={<Inventory />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
```

- [ ] **Step 6: Commit**

```bash
git add index.html vite.config.ts tsconfig.json tsconfig.node.json src/
git commit -m "feat: scaffold React app with routing, Supabase client, API and Realtime hooks"
```

---

### Task 7: Frontend Layout & Components

**Files:**
- Create: `src/index.css`
- Create: `src/components/Layout.tsx`
- Create: `src/components/Sidebar.tsx`
- Create: `src/components/StatusBadge.tsx`
- Create: `src/components/StatCard.tsx`

- [ ] **Step 1: Write base CSS**

Write `src/index.css`:
```css
*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f8fafc;color:#1e293b}
a{color:inherit;text-decoration:none}
button{cursor:pointer}
table{width:100%;border-collapse:collapse}
th{text-align:left;font-weight:600}
```

- [ ] **Step 2: Write Sidebar component**

Write `src/components/Sidebar.tsx`:
```typescript
import { NavLink } from 'react-router-dom';

const links = [
  { to: '/', label: '📈 Dashboard' },
  { to: '/outbound', label: '📤 Outbound' },
  { to: '/inbound', label: '📥 Inbound' },
  { to: '/inventory', label: '📊 Inventory' },
];

export function Sidebar() {
  return (
    <aside style={{
      width: 200, background: '#1e293b', color: '#fff',
      padding: '16px 12px', display: 'flex', flexDirection: 'column', gap: 4
    }}>
      <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 24, padding: '0 8px' }}>
        📦 SmartWMS
      </div>
      {links.map((l) => (
        <NavLink
          key={l.to}
          to={l.to}
          end={l.to === '/'}
          style={({ isActive }) => ({
            padding: '8px 12px', borderRadius: 6, fontSize: 14,
            background: isActive ? '#334155' : 'transparent',
            color: isActive ? '#fff' : '#94a3b8',
          })}
        >
          {l.label}
        </NavLink>
      ))}
    </aside>
  );
}
```

- [ ] **Step 3: Write Layout component**

Write `src/components/Layout.tsx`:
```typescript
import { useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { supabase } from '../lib/supabase';

export function Layout() {
  const [user, setUser] = useState<any>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setUser(data.session?.user ?? null));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, session) => {
      setUser(session?.user ?? null);
    });
    return () => subscription.unsubscribe();
  }, []);

  if (!user) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh' }}>
        <AuthForm onAuth={() => supabase.auth.getSession().then(({ data }) => setUser(data.session?.user))} />
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', minHeight: '100vh' }}>
      <Sidebar />
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
        <header style={{
          padding: '10px 20px', borderBottom: '1px solid #e5e7eb',
          display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 12,
          fontSize: 13, background: '#fff'
        }}>
          <span>👤 {user.email}</span>
          <button onClick={() => supabase.auth.signOut().then(() => setUser(null))}
            style={{ padding: '4px 12px', borderRadius: 4, border: '1px solid #d1d5db', background: '#fff', fontSize: 12 }}>
            Sign out
          </button>
        </header>
        <main style={{ flex: 1, padding: 24 }}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function AuthForm({ onAuth }: { onAuth: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLogin, setIsLogin] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    const { error: authError } = isLogin
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signUp({ email, password });

    if (authError) {
      setError(authError.message);
    } else {
      onAuth();
    }
    setLoading(false);
  };

  return (
    <form onSubmit={handleSubmit} style={{
      background: '#fff', padding: 32, borderRadius: 8, boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
      width: 360, display: 'flex', flexDirection: 'column', gap: 16
    }}>
      <h2 style={{ fontSize: 20, textAlign: 'center' }}>📦 SmartWMS</h2>
      {error && <div style={{ color: '#dc2626', fontSize: 13, padding: '8px', background: '#fef2f2', borderRadius: 4 }}>{error}</div>}
      <input type="email" placeholder="Email" value={email} onChange={e => setEmail(e.target.value)}
        style={{ padding: '8px 12px', border: '1px solid #d1d5db', borderRadius: 4, fontSize: 14 }} required />
      <input type="password" placeholder="Password" value={password} onChange={e => setPassword(e.target.value)}
        style={{ padding: '8px 12px', border: '1px solid #d1d5db', borderRadius: 4, fontSize: 14 }} required />
      <button type="submit" disabled={loading}
        style={{ padding: '10px', background: '#4f46e5', color: '#fff', border: 'none', borderRadius: 4, fontSize: 14, fontWeight: 600 }}>
        {loading ? '...' : isLogin ? 'Sign In' : 'Sign Up'}
      </button>
      <button type="button" onClick={() => setIsLogin(!isLogin)}
        style={{ background: 'none', border: 'none', color: '#4f46e5', fontSize: 13 }}>
        {isLogin ? 'Create account' : 'Sign in instead'}
      </button>
    </form>
  );
}
```

- [ ] **Step 4: Write StatusBadge and StatCard**

Write `src/components/StatusBadge.tsx`:
```typescript
const colors: Record<string, { bg: string; text: string }> = {
  draft: { bg: '#f1f5f9', text: '#475569' },
  pending: { bg: '#fef9c3', text: '#854d0e' },
  picking: { bg: '#dbeafe', text: '#1e40af' },
  receiving: { bg: '#dbeafe', text: '#1e40af' },
  shipped: { bg: '#bbf7d0', text: '#166534' },
  completed: { bg: '#dcfce7', text: '#14532d' },
  cancelled: { bg: '#fee2e2', text: '#991b1b' },
};

export function StatusBadge({ status }: { status: string }) {
  const c = colors[status] || colors.draft;
  return (
    <span style={{
      background: c.bg, color: c.text, padding: '2px 8px',
      borderRadius: 10, fontSize: 12, fontWeight: 500
    }}>
      {status}
    </span>
  );
}
```

Write `src/components/StatCard.tsx`:
```typescript
export function StatCard({ label, value, color }: { label: string; value: number | string; color: string }) {
  return (
    <div style={{ background: '#fff', padding: 20, borderRadius: 8, borderLeft: `4px solid ${color}`, boxShadow: '0 1px 2px rgba(0,0,0,0.05)' }}>
      <div style={{ fontSize: 28, fontWeight: 700, color }}>{value}</div>
      <div style={{ fontSize: 12, color: '#6b7280', marginTop: 4 }}>{label}</div>
    </div>
  );
}
```

- [ ] **Step 5: Commit**

```bash
git add src/index.css src/components/
git commit -m "feat: add layout shell with auth, sidebar, and shared components"
```

---

### Task 8: Frontend Outbound Page (Priority)

**Files:**
- Create: `src/pages/Outbound.tsx`

- [ ] **Step 1: Write Outbound page**

Write `src/pages/Outbound.tsx`:
```typescript
import { useEffect, useState } from 'react';
import { apiGet, apiPost } from '../hooks/useApi';
import { StatusBadge } from '../components/StatusBadge';

interface OutboundOrder {
  id: string; order_no: string; customer_name: string;
  status: string; created_at: string;
}

interface Product { id: string; sku: string; name: string }

export function Outbound() {
  const [orders, setOrders] = useState<OutboundOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [showCreate, setShowCreate] = useState(false);

  const fetchOrders = async () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (statusFilter) params.set('status', statusFilter);
    const { data } = await apiGet<OutboundOrder[]>(`/api-outbound/orders?${params}`);
    setOrders(data || []);
    setLoading(false);
  };

  useEffect(() => { fetchOrders(); }, [statusFilter]);

  const handleAction = async (order: OutboundOrder, action: string) => {
    const { error } = await apiPost(`/api-outbound/orders/${order.id}/${action}`, {});
    if (error) {
      import('react-hot-toast').then(t => t.toast.error(error));
    } else {
      fetchOrders();
    }
  };

  const actionButton = (order: OutboundOrder) => {
    if (order.status === 'draft' || order.status === 'pending') {
      return (
        <div style={{ display: 'flex', gap: 4 }}>
          <button onClick={() => handleAction(order, 'pick')}
            style={btnStyle('#4f46e5')}>→ Pick</button>
          <button onClick={() => handleAction(order, 'cancel')}
            style={btnStyle('#dc2626')}>Cancel</button>
        </div>
      );
    }
    if (order.status === 'picking') {
      return <button onClick={() => handleAction(order, 'ship')} style={btnStyle('#059669')}>→ Ship</button>;
    }
    return null;
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        <h2>📤 Outbound Orders</h2>
        <button onClick={() => setShowCreate(true)} style={btnStyle('#4f46e5')}>+ New Outbound</button>
      </div>

      <div style={{ display: 'flex', gap: 12, marginBottom: 16 }}>
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}
          style={{ padding: '6px 12px', border: '1px solid #d1d5db', borderRadius: 4, fontSize: 13 }}>
          <option value="">All Status</option>
          <option value="draft">Draft</option>
          <option value="pending">Pending</option>
          <option value="picking">Picking</option>
          <option value="shipped">Shipped</option>
          <option value="completed">Completed</option>
        </select>
      </div>

      <div style={{ background: '#fff', borderRadius: 8, boxShadow: '0 1px 2px rgba(0,0,0,0.05)', overflow: 'hidden' }}>
        <table>
          <thead>
            <tr style={{ background: '#f9fafb', borderBottom: '2px solid #e5e7eb', fontSize: 13 }}>
              <th style={{ padding: '10px 16px' }}>Order No</th>
              <th style={{ padding: '10px 16px' }}>Customer</th>
              <th style={{ padding: '10px 16px' }}>Status</th>
              <th style={{ padding: '10px 16px' }}>Created</th>
              <th style={{ padding: '10px 16px' }}></th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={5} style={{ padding: 24, textAlign: 'center', color: '#9ca3af' }}>Loading...</td></tr>
            ) : orders.length === 0 ? (
              <tr><td colSpan={5} style={{ padding: 24, textAlign: 'center', color: '#9ca3af' }}>No orders yet</td></tr>
            ) : orders.map(o => (
              <tr key={o.id} style={{ borderBottom: '1px solid #f3f4f6', fontSize: 14 }}>
                <td style={{ padding: '10px 16px', fontWeight: 500 }}>{o.order_no}</td>
                <td style={{ padding: '10px 16px' }}>{o.customer_name}</td>
                <td style={{ padding: '10px 16px' }}><StatusBadge status={o.status} /></td>
                <td style={{ padding: '10px 16px', color: '#6b7280' }}>{new Date(o.created_at).toLocaleDateString()}</td>
                <td style={{ padding: '10px 16px' }}>{actionButton(o)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {showCreate && <CreateOutboundModal onClose={() => setShowCreate(false)} onCreated={fetchOrders} />}
    </div>
  );
}

function CreateOutboundModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [customerName, setCustomerName] = useState('');
  const [warehouseId, setWarehouseId] = useState('00000000-0000-0000-0000-000000000001');
  const [products, setProducts] = useState<Product[]>([]);
  const [items, setItems] = useState<{ product_id: string; requested_qty: number }[]>([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    apiGet<{ id: string; sku: string; name: string }[]>('/api-inbound/orders?pageSize=100')
      .then(() => {
        // Fallback: fetch products via inventory
        return apiGet<any[]>('/api-inventory?pageSize=100');
      })
      .then(({ data }) => {
        if (data) {
          // Extract unique products from inventory
          const seen = new Set<string>();
          const prods: Product[] = [];
          for (const inv of data) {
            if (inv.product && !seen.has(inv.product.sku)) {
              seen.add(inv.product.sku);
              prods.push({ id: inv.product_id, sku: inv.product.sku, name: inv.product.name });
            }
          }
          setProducts(prods);
        }
      });
  }, []);

  const addItem = () => setItems([...items, { product_id: products[0]?.id || '', requested_qty: 1 }]);

  const handleSubmit = async () => {
    setSubmitting(true);
    const { error } = await apiPost('/api-outbound/orders', {
      warehouse_id: warehouseId, customer_name: customerName, items,
    });
    setSubmitting(false);
    if (error) {
      import('react-hot-toast').then(t => t.toast.error(error));
    } else {
      import('react-hot-toast').then(t => t.toast.success('Order created'));
      onCreated();
      onClose();
    }
  };

  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.3)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100
    }} onClick={onClose}>
      <div style={{ background: '#fff', borderRadius: 8, padding: 24, width: 500, maxHeight: '80vh', overflow: 'auto' }}
        onClick={e => e.stopPropagation()}>
        <h3 style={{ marginBottom: 16 }}>New Outbound Order</h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <input placeholder="Customer Name" value={customerName}
            onChange={e => setCustomerName(e.target.value)}
            style={{ padding: '8px 12px', border: '1px solid #d1d5db', borderRadius: 4, fontSize: 14 }} />
          {items.map((item, i) => (
            <div key={i} style={{ display: 'flex', gap: 8 }}>
              <select value={item.product_id} onChange={e => {
                const copy = [...items]; copy[i].product_id = e.target.value; setItems(copy);
              }} style={{ flex: 1, padding: '8px', border: '1px solid #d1d5db', borderRadius: 4, fontSize: 13 }}>
                {products.map(p => (
                  <option key={p.id} value={p.id}>{p.sku} - {p.name}</option>
                ))}
              </select>
              <input type="number" min={1} value={item.requested_qty} onChange={e => {
                const copy = [...items]; copy[i].requested_qty = parseInt(e.target.value) || 0; setItems(copy);
              }} style={{ width: 80, padding: '8px', border: '1px solid #d1d5db', borderRadius: 4, fontSize: 13 }} />
              <button onClick={() => setItems(items.filter((_, j) => j !== i))}
                style={{ padding: '4px 8px', border: 'none', background: '#fee2e2', color: '#dc2626', borderRadius: 4 }}>✕</button>
            </div>
          ))}
          <button onClick={addItem} style={{ padding: '6px', border: '1px dashed #d1d5db', borderRadius: 4, background: 'none', fontSize: 13 }}>
            + Add Item
          </button>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 8 }}>
            <button onClick={onClose} style={btnStyle('#6b7280')}>Cancel</button>
            <button onClick={handleSubmit} disabled={submitting || !customerName || items.length === 0}
              style={btnStyle('#4f46e5')}>
              {submitting ? 'Creating...' : 'Create Order'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function btnStyle(color: string): React.CSSProperties {
  return {
    padding: '6px 14px', background: color, color: '#fff',
    border: 'none', borderRadius: 4, fontSize: 13, fontWeight: 500,
    cursor: 'pointer',
  };
}
```

- [ ] **Step 2: Verify it builds**

```bash
npm run build
```

Expected: No errors.

- [ ] **Step 3: Commit**

```bash
git add src/pages/Outbound.tsx
git commit -m "feat: add outbound orders page with create modal and status actions"
```

---

### Task 9: Frontend Dashboard, Inbound, and Inventory Pages

**Files:**
- Create: `src/pages/Dashboard.tsx`
- Create: `src/pages/Inbound.tsx`
- Create: `src/pages/Inventory.tsx`

- [ ] **Step 1: Write Dashboard page**

Write `src/pages/Dashboard.tsx`:
```typescript
import { useEffect, useState } from 'react';
import { apiGet } from '../hooks/useApi';
import { useRealtime } from '../hooks/useRealtime';
import { StatCard } from '../components/StatCard';

interface Stats { total_skus: number; inbound_today: number; outbound_today: number; pending_orders: number; low_stock_count: number }
interface Activity { id: string; type: string; quantity_change: number; reference_type: string; reference_id: string; created_at: string; product?: { sku: string; name: string } }

export function Dashboard() {
  const [stats, setStats] = useState<Stats>({ total_skus: 0, inbound_today: 0, outbound_today: 0, pending_orders: 0, low_stock_count: 0 });
  const [activities, setActivities] = useState<Activity[]>([]);
  const [reconnectCount, setReconnectCount] = useState(0);

  const fetchData = async () => {
    const [statsRes, actRes] = await Promise.all([
      apiGet<Stats>('/api-dashboard/stats'),
      apiGet<Activity[]>('/api-dashboard/activities'),
    ]);
    if (statsRes.data) setStats(statsRes.data);
    if (actRes.data) setActivities(actRes.data);
  };

  useEffect(() => { fetchData(); }, []);

  // Realtime subscription for live activity feed
  useRealtime('inventory_transactions', undefined, () => {
    // Refresh activities and stats when any transaction occurs
    fetchData();
  });

  const typeLabel = (t: string) => t === 'inbound' ? '📥' : t === 'outbound' ? '📤' : '📊';

  return (
    <div>
      <h2 style={{ marginBottom: 20 }}>📈 Dashboard</h2>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 16, marginBottom: 24 }}>
        <StatCard label="Total SKUs" value={stats.total_skus} color="#4f46e5" />
        <StatCard label="Inbound Today" value={stats.inbound_today} color="#059669" />
        <StatCard label="Outbound Today" value={stats.outbound_today} color="#d97706" />
        <StatCard label="Pending Orders" value={stats.pending_orders} color="#2563eb" />
        <StatCard label="Low Stock ⚠️" value={stats.low_stock_count} color={stats.low_stock_count > 0 ? '#dc2626' : '#6b7280'} />
      </div>

      <div style={{ background: '#fff', borderRadius: 8, padding: 16, boxShadow: '0 1px 2px rgba(0,0,0,0.05)' }}>
        <h3 style={{ fontSize: 15, marginBottom: 12 }}>🕐 Recent Activity</h3>
        <div style={{ fontSize: 13 }}>
          {activities.length === 0 ? (
            <div style={{ color: '#9ca3af', padding: 16, textAlign: 'center' }}>No activity yet</div>
          ) : activities.map(a => (
            <div key={a.id} style={{
              padding: '8px 0', borderBottom: '1px solid #f3f4f6',
              display: 'flex', justifyContent: 'space-between', alignItems: 'center'
            }}>
              <span>
                {typeLabel(a.type)} <strong>{a.reference_type === 'outbound_order' ? '📤' : a.reference_type === 'inbound_order' ? '📥' : '📊'}</strong>
                {' '}{a.product?.name || 'Unknown'} — {Math.abs(a.quantity_change)} {a.type === 'outbound' ? 'shipped' : a.type === 'inbound' ? 'received' : 'adjusted'}
              </span>
              <span style={{ color: '#9ca3af' }}>{new Date(a.created_at).toLocaleTimeString()}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Write Inbound page**

Write `src/pages/Inbound.tsx`:
```typescript
import { useEffect, useState } from 'react';
import { apiGet, apiPost } from '../hooks/useApi';
import { StatusBadge } from '../components/StatusBadge';

interface InboundOrder {
  id: string; order_no: string; status: string;
  created_at: string; items?: any[];
}

export function Inbound() {
  const [orders, setOrders] = useState<InboundOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');

  const fetchOrders = async () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (statusFilter) params.set('status', statusFilter);
    const { data } = await apiGet<InboundOrder[]>(`/api-inbound/orders?${params}`);
    setOrders(data || []);
    setLoading(false);
  };

  useEffect(() => { fetchOrders(); }, [statusFilter]);

  const handleReceive = async (orderId: string) => {
    const { data: order } = await apiGet<InboundOrder>(`/api-inbound/orders/${orderId}`);
    if (!order?.items) return;

    const items = order.items.map(i => ({ id: i.id, received_qty: i.expected_qty }));
    const { error } = await apiPost(`/api-inbound/orders/${orderId}/receive`, { items });
    if (error) {
      import('react-hot-toast').then(t => t.toast.error(error));
    } else {
      import('react-hot-toast').then(t => t.toast.success('Received successfully'));
      fetchOrders();
    }
  };

  return (
    <div>
      <h2 style={{ marginBottom: 20 }}>📥 Inbound Orders</h2>
      <div style={{ display: 'flex', gap: 12, marginBottom: 16 }}>
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}
          style={{ padding: '6px 12px', border: '1px solid #d1d5db', borderRadius: 4, fontSize: 13 }}>
          <option value="">All Status</option>
          <option value="draft">Draft</option>
          <option value="pending">Pending</option>
          <option value="receiving">Receiving</option>
          <option value="completed">Completed</option>
        </select>
      </div>

      <div style={{ background: '#fff', borderRadius: 8, boxShadow: '0 1px 2px rgba(0,0,0,0.05)', overflow: 'hidden' }}>
        <table>
          <thead>
            <tr style={{ background: '#f9fafb', borderBottom: '2px solid #e5e7eb', fontSize: 13 }}>
              <th style={{ padding: '10px 16px' }}>Order No</th>
              <th style={{ padding: '10px 16px' }}>Status</th>
              <th style={{ padding: '10px 16px' }}>Created</th>
              <th style={{ padding: '10px 16px' }}></th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={4} style={{ padding: 24, textAlign: 'center', color: '#9ca3af' }}>Loading...</td></tr>
            ) : orders.length === 0 ? (
              <tr><td colSpan={4} style={{ padding: 24, textAlign: 'center', color: '#9ca3af' }}>No orders yet</td></tr>
            ) : orders.map(o => (
              <tr key={o.id} style={{ borderBottom: '1px solid #f3f4f6', fontSize: 14 }}>
                <td style={{ padding: '10px 16px', fontWeight: 500 }}>{o.order_no}</td>
                <td style={{ padding: '10px 16px' }}><StatusBadge status={o.status} /></td>
                <td style={{ padding: '10px 16px', color: '#6b7280' }}>{new Date(o.created_at).toLocaleDateString()}</td>
                <td style={{ padding: '10px 16px' }}>
                  {o.status === 'pending' && (
                    <button onClick={() => handleReceive(o.id)} style={btnStyle('#059669')}>→ Receive</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function btnStyle(color: string): React.CSSProperties {
  return { padding: '6px 14px', background: color, color: '#fff', border: 'none', borderRadius: 4, fontSize: 13, fontWeight: 500, cursor: 'pointer' };
}
```

- [ ] **Step 3: Write Inventory page**

Write `src/pages/Inventory.tsx`:
```typescript
import { useEffect, useState } from 'react';
import { apiGet } from '../hooks/useApi';

interface InvRecord {
  id: string; product_id: string; warehouse_id: string; location_id: string;
  quantity: number; updated_at: string;
  product?: { sku: string; name: string; unit: string };
  location?: { code: string };
}

export function Inventory() {
  const [records, setRecords] = useState<InvRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);

  const fetchData = async () => {
    setLoading(true);
    const params = new URLSearchParams({ pageSize: '100' });
    if (search) params.set('search', search);
    if (lowStockOnly) params.set('lowStock', 'true');
    const { data } = await apiGet<InvRecord[]>(`/api-inventory?${params}`);
    setRecords(data || []);
    setLoading(false);
  };

  useEffect(() => { fetchData(); }, [search, lowStockOnly]);

  return (
    <div>
      <h2 style={{ marginBottom: 20 }}>📊 Inventory</h2>

      <div style={{ display: 'flex', gap: 12, marginBottom: 16 }}>
        <input type="search" placeholder="Search SKU or name..." value={search}
          onChange={e => setSearch(e.target.value)}
          style={{ padding: '8px 12px', border: '1px solid #d1d5db', borderRadius: 4, fontSize: 13, width: 250 }} />
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
          <input type="checkbox" checked={lowStockOnly} onChange={e => setLowStockOnly(e.target.checked)} />
          Low stock only (≤10)
        </label>
      </div>

      <div style={{ background: '#fff', borderRadius: 8, boxShadow: '0 1px 2px rgba(0,0,0,0.05)', overflow: 'hidden' }}>
        <table>
          <thead>
            <tr style={{ background: '#f9fafb', borderBottom: '2px solid #e5e7eb', fontSize: 13 }}>
              <th style={{ padding: '10px 16px' }}>SKU</th>
              <th style={{ padding: '10px 16px' }}>Product</th>
              <th style={{ padding: '10px 16px' }}>Location</th>
              <th style={{ padding: '10px 16px', textAlign: 'right' }}>Quantity</th>
              <th style={{ padding: '10px 16px' }}>Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={5} style={{ padding: 24, textAlign: 'center', color: '#9ca3af' }}>Loading...</td></tr>
            ) : records.length === 0 ? (
              <tr><td colSpan={5} style={{ padding: 24, textAlign: 'center', color: '#9ca3af' }}>No inventory records</td></tr>
            ) : records.map(r => {
              const isLow = r.quantity <= 10;
              return (
                <tr key={r.id} style={{
                  borderBottom: '1px solid #f3f4f6', fontSize: 14,
                  background: isLow ? '#fef2f2' : undefined
                }}>
                  <td style={{ padding: '10px 16px', fontWeight: 500 }}>{r.product?.sku || '-'}</td>
                  <td style={{ padding: '10px 16px' }}>{r.product?.name || '-'}</td>
                  <td style={{ padding: '10px 16px' }}>{r.location?.code || '-'}</td>
                  <td style={{ padding: '10px 16px', textAlign: 'right', fontWeight: isLow ? 700 : 400, color: isLow ? '#dc2626' : undefined }}>
                    {r.quantity}
                  </td>
                  <td style={{ padding: '10px 16px' }}>
                    {isLow ? '⚠️ Low' : '✅'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Build and verify**

```bash
npm run build
```
Expected: No errors.

- [ ] **Step 5: Commit**

```bash
git add src/pages/
git commit -m "feat: add dashboard, inbound, and inventory pages"
```

---

### Task 10: End-to-End Smoke Test

- [ ] **Step 1: Start the dev server**

```bash
npm run dev
```

- [ ] **Step 2: Manual smoke test checklist**

Run through the full closed loop:

1. Open browser → see login page → sign up / sign in
2. **Dashboard**: see 0 stats (or seeded data), no errors
3. **Outbound**: Click "New Outbound" → fill customer name → add item → create → see order in list with "draft" status
4. **Outbound**: Click "→ Pick" on the order → status changes to "picking"
5. **Outbound**: Click "→ Ship" → status changes to "completed" or "shipped"
6. **Dashboard**: See "Outbound Today" count increase, activity feed shows the shipment
7. **Inventory**: See stock quantity decreased for the shipped product
8. **Inbound**: Create a new inbound order, receive it, verify inventory increases

- [ ] **Step 3: Commit if all passes**

```bash
git add -A
git commit -m "test: end-to-end smoke test passed"
```

---

## Summary

| Task | Files | Key Deliverable |
|------|-------|-----------------|
| 1 | `package.json`, `.env` | Project scaffold + dependencies |
| 2 | `migrations/...sql` | 9 tables + DB functions + RLS + seed data |
| 3 | `functions/_shared/` | Shared types, DB client, JWT auth |
| 4 | `functions/api-outbound/` | Outbound CRUD + pick/ship/cancel |
| 5 | `functions/api-{inbound,inventory,dashboard}/` | Inbound receive, inventory query/adjust, dashboard stats |
| 6 | `src/main.tsx`, `src/App.tsx`, hooks | React scaffold + client + API/Realtime hooks |
| 7 | `src/components/` | Layout, Sidebar, StatusBadge, StatCard |
| 8 | `src/pages/Outbound.tsx` | Outbound order table + create modal |
| 9 | `src/pages/{Dashboard,Inbound,Inventory}.tsx` | Dashboard stats + activity, Inbound list, Inventory browser |
| 10 | E2E smoke test | Verify full inbound→inventory→outbound loop |
