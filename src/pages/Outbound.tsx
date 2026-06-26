import { useEffect, useState } from 'react';
import { apiGet, apiPost } from '../hooks/useApi';
import { StatusBadge } from '../components/StatusBadge';
import toast from 'react-hot-toast';

interface OutboundOrder {
  id: string; order_no: string; customer_name: string;
  status: string; created_at: string;
}

interface ProductOption { id: string; sku: string; name: string }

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
      toast.error(error);
    } else {
      toast.success(`${action} successful`);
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
  const [warehouseId] = useState('00000000-0000-0000-0000-000000000001');
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [items, setItems] = useState<{ product_id: string; requested_qty: number }[]>([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    apiGet<any[]>('/api-inventory?pageSize=100').then(({ data }) => {
      if (data) {
        const seen = new Set<string>();
        const prods: ProductOption[] = [];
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

  const updateItem = (i: number, field: string, value: any) => {
    const copy = [...items];
    (copy[i] as any)[field] = value;
    setItems(copy);
  };

  const handleSubmit = async () => {
    if (!customerName.trim()) {
      toast.error('Customer name is required');
      return;
    }
    if (items.length === 0) {
      toast.error('At least one item is required');
      return;
    }
    setSubmitting(true);
    const { error } = await apiPost('/api-outbound/orders', {
      warehouse_id: warehouseId, customer_name: customerName, items,
    });
    setSubmitting(false);
    if (error) {
      toast.error(error);
    } else {
      toast.success('Order created');
      onCreated();
      onClose();
    }
  };

  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.3)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100
    }} onClick={onClose}>
      <div style={{ background: '#fff', borderRadius: 8, padding: 24, width: 520, maxHeight: '80vh', overflow: 'auto' }}
        onClick={e => e.stopPropagation()}>
        <h3 style={{ marginBottom: 16 }}>New Outbound Order</h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <input placeholder="Customer Name" value={customerName}
            onChange={e => setCustomerName(e.target.value)}
            style={{ padding: '8px 12px', border: '1px solid #d1d5db', borderRadius: 4, fontSize: 14 }} />

          {items.map((item, i) => (
            <div key={i} style={{ display: 'flex', gap: 8 }}>
              <select value={item.product_id} onChange={e => updateItem(i, 'product_id', e.target.value)}
                style={{ flex: 1, padding: '8px', border: '1px solid #d1d5db', borderRadius: 4, fontSize: 13 }}>
                <option value="">Select product...</option>
                {products.map(p => (
                  <option key={p.id} value={p.id}>{p.sku} - {p.name}</option>
                ))}
              </select>
              <input type="number" min={1} value={item.requested_qty}
                onChange={e => updateItem(i, 'requested_qty', parseInt(e.target.value) || 0)}
                style={{ width: 80, padding: '8px', border: '1px solid #d1d5db', borderRadius: 4, fontSize: 13 }} />
              <button onClick={() => setItems(items.filter((_, j) => j !== i))}
                style={{ padding: '4px 8px', border: 'none', background: '#fee2e2', color: '#dc2626', borderRadius: 4 }}>✕</button>
            </div>
          ))}

          <button onClick={addItem} disabled={products.length === 0}
            style={{ padding: '6px', border: '1px dashed #d1d5db', borderRadius: 4, background: 'none', fontSize: 13 }}>
            + Add Item
          </button>

          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 8 }}>
            <button onClick={onClose} style={btnStyle('#6b7280')}>Cancel</button>
            <button onClick={handleSubmit} disabled={submitting || !customerName.trim() || items.length === 0}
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
