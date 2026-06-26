import { NavLink } from 'react-router-dom';

const links = [
  { to: '/', label: '📈 Dashboard' },
  { to: '/outbound', label: '📤 Outbound' },
  { to: '/inbound', label: '📥 Inbound' },
  { to: '/inventory', label: '📊 Inventory' },
];

export function Sidebar() {
  return (
    <aside style={{
      width: 200, background: '#1e293b', color: '#fff',
      padding: '16px 12px', display: 'flex', flexDirection: 'column', gap: 4
    }}>
      <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 24, padding: '0 8px' }}>
        📦 SmartWMS
      </div>
      {links.map((l) => (
        <NavLink
          key={l.to}
          to={l.to}
          end={l.to === '/'}
          style={({ isActive }) => ({
            padding: '8px 12px', borderRadius: 6, fontSize: 14,
            background: isActive ? '#334155' : 'transparent',
            color: isActive ? '#fff' : '#94a3b8',
          })}
        >
          {l.label}
        </NavLink>
      ))}
    </aside>
  );
}
