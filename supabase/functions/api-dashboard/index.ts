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
