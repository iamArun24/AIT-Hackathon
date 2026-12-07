import 'server-only';
import { serverClient } from './supabase/server';
import type { Profile, RoleAssignment, Role } from './types';
export async function identity(required?: Role) {
  const db = await serverClient();
  const {
    data: { user },
    error,
  } = await db.auth.getUser();
  if (error || !user)
    throw new Error('UNAUTHORIZED: Your session has expired. Please sign in again.');
  const [p, r] = await Promise.all([
    db.from('profiles').select('*').eq('id', user.id).single<Profile>(),
    db
      .from('user_roles')
      .select('*')
      .eq('user_id', user.id)
      .eq('active', true)
      .returns<RoleAssignment[]>(),
  ]);
  if (p.error || !p.data)
    throw new Error(
      'PROFILE_REQUIRED: Your account needs a verified campus profile. Contact the administrator.'
    );
  if (r.error) throw new Error('DATA_ERROR: Role assignments could not be loaded.');
  if (p.data.account_status !== 'ACTIVE') throw new Error('FORBIDDEN: This account is disabled.');
  if (required && !r.data?.some((r) => r.role === required))
    throw new Error('FORBIDDEN: This dashboard is outside your authorized roles.');
  return { db, user, profile: p.data, roles: r.data ?? [] };
}
