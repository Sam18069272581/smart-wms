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
