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
      borderRadius: 10, fontSize: 12, fontWeight: 500, display: 'inline-block'
    }}>
      {status}
    </span>
  );
}
