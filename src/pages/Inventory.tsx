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

      <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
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
