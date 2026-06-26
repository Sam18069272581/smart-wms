import { useEffect, useState } from 'react';
import { apiGet } from '../hooks/useApi';
import { useRealtime } from '../hooks/useRealtime';
import { StatCard } from '../components/StatCard';

interface Stats { total_skus: number; inbound_today: number; outbound_today: number; pending_orders: number; low_stock_count: number }
interface Activity { id: string; type: string; quantity_change: number; reference_type: string; reference_id: string; created_at: string; product?: { sku: string; name: string } }

export function Dashboard() {
  const [stats, setStats] = useState<Stats>({ total_skus: 0, inbound_today: 0, outbound_today: 0, pending_orders: 0, low_stock_count: 0 });
  const [activities, setActivities] = useState<Activity[]>([]);

  const fetchData = async () => {
    const [statsRes, actRes] = await Promise.all([
      apiGet<Stats>('/api-dashboard/stats'),
      apiGet<Activity[]>('/api-dashboard/activities'),
    ]);
    if (statsRes.data) setStats(statsRes.data);
    if (actRes.data) setActivities(actRes.data);
  };

  useEffect(() => { fetchData(); }, []);

  useRealtime('inventory_transactions', undefined, () => {
    fetchData();
  });

  const typeIcon = (t: string) => t === 'inbound' ? '\u{1F4E5}' : t === 'outbound' ? '\u{1F4E4}' : '\u{1F4CA}';

  return (
    <div>
      <h2 style={{ marginBottom: 20 }}>{'\u{1F4C8}'} Dashboard</h2>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 16, marginBottom: 24 }}>
        <StatCard label="Total SKUs" value={stats.total_skus} color="#4f46e5" />
        <StatCard label="Inbound Today" value={stats.inbound_today} color="#059669" />
        <StatCard label="Outbound Today" value={stats.outbound_today} color="#d97706" />
        <StatCard label="Pending Orders" value={stats.pending_orders} color="#2563eb" />
        <StatCard label={'Low Stock ⚠️'} value={stats.low_stock_count} color={stats.low_stock_count > 0 ? '#dc2626' : '#6b7280'} />
      </div>

      <div style={{ background: '#fff', borderRadius: 8, padding: 16, boxShadow: '0 1px 2px rgba(0,0,0,0.05)' }}>
        <h3 style={{ fontSize: 15, marginBottom: 12 }}>{'🕐'} Recent Activity</h3>
        <div style={{ fontSize: 13 }}>
          {activities.length === 0 ? (
            <div style={{ color: '#9ca3af', padding: 16, textAlign: 'center' }}>No activity yet</div>
          ) : activities.map(a => (
            <div key={a.id} style={{
              padding: '8px 0', borderBottom: '1px solid #f3f4f6',
              display: 'flex', justifyContent: 'space-between', alignItems: 'center'
            }}>
              <span>
                {typeIcon(a.type)} <strong>{a.product?.name || 'Unknown'}</strong>
                {' — '}{Math.abs(a.quantity_change)} {a.type === 'outbound' ? 'shipped' : a.type === 'inbound' ? 'received' : 'adjusted'}
              </span>
              <span style={{ color: '#9ca3af' }}>{new Date(a.created_at).toLocaleTimeString()}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
