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
  const { items } = body;

  if (!items?.length) {
    return json({ data: null, error: 'items with received quantities required' }, 422);
  }

  for (const item of items) {
    await db.from('inbound_items').update({ received_qty: item.received_qty }).eq('id', item.id);
  }

  await db.from('inbound_orders')
    .update({ status: 'receiving', updated_at: new Date().toISOString() })
    .eq('id', id);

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
