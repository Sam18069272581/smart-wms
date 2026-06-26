import { supabase } from '../lib/supabase';

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit = {}
): Promise<{ data: T | null; error: string | null }> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) {
    return { data: null, error: 'Not authenticated' };
  }

  const baseUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1`;
  const res = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      'Authorization': `Bearer ${session.access_token}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });

  const json = await res.json();
  return json;
}

export async function apiGet<T = unknown>(path: string): Promise<{ data: T | null; error: string | null }> {
  return apiFetch<T>(path);
}

export async function apiPost<T = unknown>(path: string, body: unknown): Promise<{ data: T | null; error: string | null }> {
  return apiFetch<T>(path, { method: 'POST', body: JSON.stringify(body) });
}
