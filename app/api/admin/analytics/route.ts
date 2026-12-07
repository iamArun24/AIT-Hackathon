import { z } from 'zod';
import { identity } from '@/lib/auth';
import { fail, ok } from '@/lib/api';
export async function GET(request: Request) {
  try {
    const { db } = await identity('ADMIN');
    const filters = Object.fromEntries(new URL(request.url).searchParams);
    for (const key of ['department', 'hostel', 'authority'])
      if (filters[key]) z.uuid().parse(filters[key]);
    for (const key of ['from', 'to'])
      if (filters[key]) z.iso.datetime({ offset: true }).parse(filters[key]);
    const { data, error } = await db.rpc('admin_analytics', { filters });
    if (error) throw new Error(error.message);
    return ok(data);
  } catch (e) {
    return fail(e);
  }
}
