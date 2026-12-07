import { redirect, notFound } from 'next/navigation';
import { loadWorkspace } from '@/lib/workspace';
import { configured } from '@/lib/supabase/server';
import { roles, type Role } from '@/lib/types';
import { WorkspaceApp } from '@/components/workspace-app';
export const dynamic = 'force-dynamic';
export default async function Page({ params }: { params: Promise<{ role: string }> }) {
  const { role } = await params;
  const upper = role.toUpperCase() as Role;
  if (!roles.includes(upper)) notFound();
  if (!configured()) redirect('/');
  let data;
  try {
    data = await loadWorkspace(upper);
  } catch (e) {
    const message = e instanceof Error ? e.message : '';
    if (message.startsWith('UNAUTHORIZED')) redirect('/login?error=expired');
    if (message.startsWith('FORBIDDEN') || message.startsWith('PROFILE_REQUIRED'))
      redirect('/unauthorized');
    throw e;
  }
  return <WorkspaceApp initial={data} role={upper} />;
}
