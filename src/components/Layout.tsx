import { useEffect, useState, FormEvent } from 'react';
import { Outlet } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { supabase } from '../lib/supabase';

export function Layout() {
  const [user, setUser] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setUser(data.session?.user ?? null);
      setLoading(false);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, session) => {
      setUser(session?.user ?? null);
    });
    return () => subscription.unsubscribe();
  }, []);

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh' }}>
        <p style={{ color: '#9ca3af' }}>Loading...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh' }}>
        <AuthForm />
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', minHeight: '100vh' }}>
      <Sidebar />
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
        <header style={{
          padding: '10px 20px', borderBottom: '1px solid #e5e7eb',
          display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 12,
          fontSize: 13, background: '#fff'
        }}>
          <span>👤 {user.email}</span>
          <button onClick={() => supabase.auth.signOut()}
            style={{ padding: '4px 12px', borderRadius: 4, border: '1px solid #d1d5db', background: '#fff', fontSize: 12 }}>
            Sign out
          </button>
        </header>
        <main style={{ flex: 1, padding: 24 }}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function AuthForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLogin, setIsLogin] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');

    const { error: authError } = isLogin
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signUp({ email, password });

    if (authError) {
      setError(authError.message);
    }
    setSubmitting(false);
  };

  return (
    <form onSubmit={handleSubmit} style={{
      background: '#fff', padding: 32, borderRadius: 8, boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
      width: 360, display: 'flex', flexDirection: 'column', gap: 16
    }}>
      <h2 style={{ fontSize: 20, textAlign: 'center' }}>📦 SmartWMS</h2>
      {error && (
        <div style={{ color: '#dc2626', fontSize: 13, padding: 8, background: '#fef2f2', borderRadius: 4 }}>{error}</div>
      )}
      <input type="email" placeholder="Email" value={email} onChange={e => setEmail(e.target.value)}
        style={{ padding: '8px 12px', border: '1px solid #d1d5db', borderRadius: 4, fontSize: 14 }} required />
      <input type="password" placeholder="Password" value={password} onChange={e => setPassword(e.target.value)}
        style={{ padding: '8px 12px', border: '1px solid #d1d5db', borderRadius: 4, fontSize: 14 }} required />
      <button type="submit" disabled={submitting}
        style={{ padding: '10px', background: '#4f46e5', color: '#fff', border: 'none', borderRadius: 4, fontSize: 14, fontWeight: 600 }}>
        {submitting ? '...' : isLogin ? 'Sign In' : 'Sign Up'}
      </button>
      <button type="button" onClick={() => setIsLogin(!isLogin)}
        style={{ background: 'none', border: 'none', color: '#4f46e5', fontSize: 13 }}>
        {isLogin ? 'Create account' : 'Sign in instead'}
      </button>
    </form>
  );
}
