import { redirect } from 'next/navigation';
import { configured } from '@/lib/supabase/server';
import { identity } from '@/lib/auth';
import { emptyWorkspace } from '@/lib/workspace';
import { WorkspaceApp } from '@/components/workspace-app';
export const dynamic = 'force-dynamic';
export default async function Page() {
  if (!configured()) return <WorkspaceApp initial={emptyWorkspace()} role="STUDENT" />;
  let target = '/login';
  try {
    const { roles } = await identity();
    target = roles.length ? `/${roles[0].role.toLowerCase()}` : '/unauthorized';
  } catch {}
  redirect(target);
}
