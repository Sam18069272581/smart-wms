import { useEffect, useState } from 'react';
import { apiGet, apiPost } from '../hooks/useApi';
import { StatusBadge } from '../components/StatusBadge';
import toast from 'react-hot-toast';

interface InboundOrder {
  id: string; order_no: string; status: string;
  created_at: string; items?: { id: string; expected_qty: number }[];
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

  const handleReceive = async (order: InboundOrder) => {
    const { data: orderDetail } = await apiGet<{ items: { id: string; expected_qty: number }[] }>(`/api-inbound/orders/${order.id}`);
    if (!orderDetail?.items?.length) {
      toast.error('No items found');
      return;
    }
    const items = orderDetail.items.map(i => ({ id: i.id, received_qty: i.expected_qty }));
    const { error } = await apiPost(`/api-inbound/orders/${order.id}/receive`, { items });
    if (error) {
      toast.error(error);
    } else {
      toast.success('Received successfully');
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
                    <button onClick={() => handleReceive(o)}
                      style={{ padding: '6px 14px', background: '#059669', color: '#fff', border: 'none', borderRadius: 4, fontSize: 13, fontWeight: 500, cursor: 'pointer' }}>→ Receive</button>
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
