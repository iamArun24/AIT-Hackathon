import { z } from 'zod';
import { fail, ok } from '@/lib/api';
import { listKinds, loadList } from '@/lib/lists';
export const dynamic = 'force-dynamic';
export async function GET(request: Request, { params }: { params: Promise<{ kind: string }> }) {
  try {
    const kind = z.enum(listKinds).parse((await params).kind);
    return ok(await loadList(kind, Object.fromEntries(new URL(request.url).searchParams)));
  } catch (error) {
    return fail(error);
  }
}
