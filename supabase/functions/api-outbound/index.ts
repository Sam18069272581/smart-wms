import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { getDb } from '../_shared/db.ts';
import { authenticate, requireRole } from '../_shared/auth.ts';
import { ApiResponse, JwtPayload } from '../_shared/types.ts';

serve(async (req: Request) => {
  const url = new URL(req.url);
  const path = url.pathname.replace('/api/outbound', '');

  try {
    const user = await authenticate(req);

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

  for (const item of items) {
    if (!item.product_id || !item.requested_qty || item.requested_qty <= 0) {
      return json({ data: null, error: 'Each item needs product_id and positive requested_qty' }, 422);
    }
  }

  const db = getDb();

  const { data: orderNo } = await db.rpc('generate_order_no', { p_prefix: 'OUT' });
  const orderNoStr = orderNo as string;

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
    return json({ data: null, error: 'Only pending orders can be picked. Current: ' + order.status }, 409);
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
    return json({ data: null, error: 'Only orders in picking status can be shipped. Current: ' + order.status }, 409);
  }

  const { data: items } = await db.from('outbound_items').select('*').eq('outbound_order_id', id);
  if (!items?.length) {
    return json({ data: null, error: 'Order has no items' }, 422);
  }

  for (const item of items) {
    await db.from('outbound_items')
      .update({ picked_qty: item.requested_qty, shipped_qty: item.requested_qty })
      .eq('id', item.id);
  }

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
    return json({ data: null, error: 'Only draft or pending orders can be cancelled. Current: ' + order.status }, 409);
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

function json(body: ApiResponse, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
