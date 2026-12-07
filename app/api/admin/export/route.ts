import { identity } from '@/lib/auth';
import { fail } from '@/lib/api';
import { csvCell } from '@/lib/utils';
import { nonEmpty } from '@/lib/workspace';
import { z } from 'zod';
export async function GET(request: Request) {
  try {
    const { db } = await identity('ADMIN');
    const params = new URL(request.url).searchParams;
    for (const key of ['department', 'hostel', 'authority'])
      if (params.get(key)) z.uuid().parse(params.get(key));
    for (const key of ['from', 'to'])
      if (params.get(key)) z.iso.datetime({ offset: true }).parse(params.get(key));
    const scoped = Boolean(params.get('department') || params.get('hostel'));
    let query = db
      .from('leave_requests')
      .select(
        `reference,student_id,leave_type,status,priority,starts_at,expected_return_at,submitted_at${scoped ? ',profiles!student_id!inner(department_id,hostel_id)' : ''}`
      )
      .order('submitted_at', { ascending: false })
      .limit(1000);
    if (params.get('status')) query = query.eq('status', params.get('status'));
    const type = params.get('type') || params.get('leave_type');
    if (type) query = query.eq('leave_type', type);
    if (params.get('from')) query = query.gte('submitted_at', params.get('from'));
    if (params.get('to')) query = query.lt('submitted_at', params.get('to'));
    if (params.get('department'))
      query = query.eq('profiles.department_id', params.get('department'));
    if (params.get('hostel')) query = query.eq('profiles.hostel_id', params.get('hostel'));
    if (params.get('authority')) {
      const assigned = await db
        .from('approval_steps')
        .select('request_id')
        .eq('assigned_approver_id', params.get('authority'));
      if (assigned.error) throw new Error('DATA_ERROR: Export scope could not be loaded.');
      query = query.in('id', nonEmpty([...new Set(assigned.data.map((s) => s.request_id))]));
    }
    const { data, error } = await query;
    if (error) throw new Error('DATA_ERROR: Export failed.');
    const columns = [
      'reference',
      'student_id',
      'leave_type',
      'status',
      'priority',
      'starts_at',
      'expected_return_at',
      'submitted_at',
    ] as const;
    const csv = [
      columns.join(','),
      ...((data ?? []) as unknown as Record<(typeof columns)[number], unknown>[]).map((row) =>
        columns.map((c) => csvCell(row[c])).join(',')
      ),
    ].join('\r\n');
    return new Response('\uFEFF' + csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="campusflow-requests.csv"',
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (e) {
    return fail(e);
  }
}
