export function StatCard({ label, value, color }: { label: string; value: number | string; color: string }) {
  return (
    <div style={{
      background: '#fff', padding: 20, borderRadius: 8,
      borderLeft: `4px solid ${color}`,
      boxShadow: '0 1px 2px rgba(0,0,0,0.05)'
    }}>
      <div style={{ fontSize: 28, fontWeight: 700, color }}>{value}</div>
      <div style={{ fontSize: 12, color: '#6b7280', marginTop: 4 }}>{label}</div>
    </div>
  );
}
