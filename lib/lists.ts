import 'server-only';
import { z } from 'zod';
import { identity } from './auth';
import { check, matchingProfileIds, safeSearch } from './workspace';
import { normalizeExtension } from './relations';
import { listKinds, type ListKind, type Paged, type RawExtension, type Role } from './types';
import { uuid } from './validations';
/**
 * Server-side search and pagination for every list that used to be capped in the workspace
 * payload. Every query runs with the caller's session, so RLS decides what is visible.
 */
export { listKinds, type ListKind };
const adminOnly: ListKind[] = ['people', 'assignments', 'audit', 'timetable'];
const paramsSchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  size: z.coerce.number().int().min(5).max(50).default(20),
  search: z.string().max(120).optional(),
  status: z
    .string()
    .max(30)
    .regex(/^[A-Z_]*$/)
    .optional(),
  role: z
    .string()
    .max(60)
    .regex(/^[A-Z_,]*$/)
    .optional(),
  direction: z.enum(['EXIT', 'RETURN', '']).optional(),
  late: z.enum(['1', '']).optional(),
  mine: z.enum(['1', '']).optional(),
  unread: z.enum(['1', '']).optional(),
  entity: z
    .string()
    .max(30)
    .regex(/^[A-Z_]*$/)
    .optional(),
  from: z.iso.datetime({ offset: true }).optional().or(z.literal('')),
  to: z.iso.datetime({ offset: true }).optional().or(z.literal('')),
  active: z.enum(['1', '0', '']).optional(),
  hostel: uuid.optional().or(z.literal('')),
  department: uuid.optional().or(z.literal('')),
});
export type ListParams = z.infer<typeof paramsSchema>;
export function parseListParams(input: Record<string, string>) {
  return paramsSchema.parse(input);
}
export async function loadList(
  kind: ListKind,
  raw: Record<string, string>
): Promise<Paged<unknown>> {
  const p = parseListParams(raw);
  const { db, profile, roles } = await identity();
  const has = (r: Role) => roles.some((x) => x.role === r);
  if (adminOnly.includes(kind) && !has('ADMIN'))
    throw new Error('FORBIDDEN: Administrator access is required.');
  const from = (p.page - 1) * p.size;
  const to = from + p.size - 1;
  const search = safeSearch(p.search);
  const people = search ? await matchingProfileIds(db, search) : [];
  const done = <T>(result: {
    data: T[] | null;
    error: { message: string } | null;
    count: number | null;
  }) => ({
    rows: check(result) ?? [],
    count: result.count ?? 0,
    page: p.page,
    size: p.size,
  });
  // An empty id match must not fall through to "all rows".
  const none = '00000000-0000-0000-0000-000000000000';
  const ids = (list: string[]) => (list.length ? list : [none]);
  const roleList = (p.role ?? '').split(',').filter(Boolean);
  switch (kind) {
    case 'people':
    case 'directory': {
      // `role_filter` is an inner-joined alias used only to filter; `user_roles` carries every role.
      const select =
        kind === 'people'
          ? `*,user_roles(id,user_id,role,scope_type,scope_id,active)${roleList.length ? ',role_filter:user_roles!inner()' : ''}`
          : `id,full_name,email,roll_number,department_id,hostel_id,residency_type,year,section,account_status${roleList.length ? ',role_filter:user_roles!inner()' : ''}`;
      let q = db.from('profiles').select(select, { count: 'exact' }).order('full_name');
      if (roleList.length) q = q.in('role_filter.role', roleList).eq('role_filter.active', true);
      if (search)
        q = q.or(
          `full_name.ilike.%${search}%,email.ilike.%${search}%,roll_number.ilike.%${search}%`
        );
      if (p.status) q = q.eq('account_status', p.status);
      return done(await q.range(from, to));
    }
    case 'assignments': {
      let q = db
        .from('approver_assignments')
        .select(
          '*,approver:profiles!approver_id(full_name),student:profiles!student_id(full_name,roll_number),hostel:hostels(name),department:departments(name)',
          { count: 'exact' }
        )
        .order('created_at', { ascending: false });
      if (roleList.length) q = q.in('role', roleList);
      if (p.active) q = q.eq('active', p.active === '1');
      if (search) {
        const list = ids(people).join(',');
        q = q.or(`approver_id.in.(${list}),student_id.in.(${list})`);
      }
      return done(await q.range(from, to));
    }
    case 'events': {
      let q = db
        .from('gate_events')
        .select('*,student:profiles!student_id(full_name,roll_number),gate:campus_gates(name)', {
          count: 'exact',
        })
        .order('recorded_at', { ascending: false });
      if (p.direction) q = q.eq('direction', p.direction);
      if (p.late) q = q.eq('late', true);
      if (p.from) q = q.gte('recorded_at', p.from);
      if (p.to) q = q.lt('recorded_at', p.to);
      if (search) q = q.in('student_id', ids(people));
      return done(await q.range(from, to));
    }
    case 'extensions': {
      let q = db
        .from('leave_extensions')
        .select(
          '*,extension_steps(*),request:leave_requests!inner(reference,leave_type,student_id,student:profiles!student_id(full_name,roll_number))',
          { count: 'exact' }
        )
        .order('created_at', { ascending: false });
      if (p.mine) {
        const open = check<{ extension_id: string }[]>(
          await db
            .from('extension_steps')
            .select('extension_id')
            .eq('assigned_approver_id', profile.id)
            .eq('status', 'PENDING')
        );
        q = q.in('id', ids(open.map((s) => s.extension_id)));
      }
      if (p.status) q = q.eq('status', p.status);
      if (search) {
        const ref = /^(?:CF-)?(\d+)$/i.exec(search);
        q = ref
          ? q.eq('request.reference', Number(ref[1]))
          : q.in('request.student_id', ids(people));
      }
      const result = await q.range(from, to);
      const page = done(result);
      return { ...page, rows: (page.rows as RawExtension[]).map(normalizeExtension) };
    }
    case 'notifications': {
      let q = db
        .from('notifications')
        .select('id,title,message,related_entity_id,notification_type,read_at,created_at', {
          count: 'exact',
        })
        .eq('recipient_id', profile.id)
        .order('created_at', { ascending: false });
      if (p.unread) q = q.is('read_at', null);
      return done(await q.range(from, to));
    }
    case 'audit': {
      let q = db
        .from('audit_logs')
        .select('*,actor:profiles!actor_id(full_name)', { count: 'exact' })
        .order('occurred_at', { ascending: false });
      if (p.entity) q = q.eq('entity_type', p.entity);
      if (p.from) q = q.gte('occurred_at', p.from);
      if (p.to) q = q.lt('occurred_at', p.to);
      if (search) {
        const text = search.toUpperCase().replace(/\s+/g, '_');
        q = q.or(
          `action.ilike.%${text}%,explanation.ilike.%${search}%${people.length ? `,actor_id.in.(${people.join(',')})` : ''}`
        );
      }
      return done(await q.range(from, to));
    }
    case 'outside':
    case 'overdue': {
      let q = db
        .from('gate_passes')
        .select(
          '*,student:profiles!student_id(full_name,roll_number),request:leave_requests(reference,leave_type)',
          { count: 'exact' }
        )
        .eq('movement', 'OUTSIDE')
        .order('valid_until');
      if (kind === 'overdue') q = q.lt('valid_until', new Date().toISOString());
      if (search) q = q.in('student_id', ids(people));
      return done(await q.range(from, to));
    }
    case 'passes': {
      const q = db
        .from('gate_passes')
        .select(
          '*,request:leave_requests(reference,leave_type,profiles!student_id(full_name,roll_number))',
          { count: 'exact' }
        )
        .eq('student_id', profile.id)
        .order('issued_at', { ascending: false });
      return done(await q.range(from, to));
    }
    case 'timetable': {
      let q = db
        .from('timetable_blocks')
        .select('id,department_id,year,section,weekday,starts_at,ends_at,title,active', {
          count: 'exact',
        })
        .order('weekday')
        .order('starts_at');
      if (p.active) q = q.eq('active', p.active === '1');
      if (p.department) q = q.eq('department_id', p.department);
      if (search) q = q.ilike('title', `%${search}%`);
      return done(await q.range(from, to));
    }
  }
}
