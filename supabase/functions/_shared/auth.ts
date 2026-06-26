import { JwtPayload } from './types.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;

export async function authenticate(req: Request): Promise<JwtPayload> {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    throw new AuthError('Missing or invalid Authorization header');
  }

  const token = authHeader.slice(7);

  const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { Authorization: `Bearer ${token}`, apikey: Deno.env.get('SUPABASE_ANON_KEY')! },
  });

  if (!res.ok) {
    throw new AuthError('Invalid or expired token');
  }

  const { id, email } = await res.json();

  const { getDb } = await import('./db.ts');
  const db = getDb();
  const { data: profile } = await db
    .from('profiles')
    .select('role, warehouse_id')
    .eq('auth_user_id', id)
    .single();

  if (!profile) {
    throw new AuthError('User profile not found');
  }

  return { sub: id, email, role: profile.role, warehouse_id: profile.warehouse_id };
}

export function requireRole(user: JwtPayload, ...roles: string[]): void {
  if (!roles.includes(user.role)) {
    throw new ForbiddenError(`Required role: ${roles.join(' or ')}, got: ${user.role}`);
  }
}

export class AuthError extends Error {
  status = 401;
  constructor(message: string) {
    super(message);
    this.name = 'AuthError';
  }
}

export class ForbiddenError extends Error {
  status = 403;
  constructor(message: string) {
    super(message);
    this.name = 'ForbiddenError';
  }
}
