import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { identity } from './auth';
import { normalizeRequest } from './relations';
import type { Workspace, Role, RawRequestRow, Reference, Policy, Settings, Metrics } from './types';
export const defaultSettings: Settings = {
  timezone: 'Asia/Kolkata',
  max_days: 14,
  token_seconds: 90,
  emergency_contact_required: false,
  blocked_dates: [],
  timetable_source: null,
  reminder_minutes: 30,
  outpass_start_time: '07:00',
  outpass_end_time: '22:00',
};
export const emptyMetrics: Metrics = {
  total: 0,
  pending: 0,
  approved: 0,
  rejected: 0,
  active: 0,
  outside: 0,
  overdue: 0,
  actionable: 0,
  expired: 0,
  extensions: 0,
  unread: 0,
  revision: null,
};
export function emptyWorkspace(): Workspace {
  return {
    configured: false,
    profile: null,
    roles: [],
    requests: [],
    requestCount: 0,
    page: 1,
    gates: [],
    categories: [],
    departments: [],
    hostels: [],
    rooms: [],
    policies: [],
    settings: defaultSettings,
    metrics: emptyMetrics,
  };
}
export const REQUEST_PAGE_SIZE = 10;
export const REQUEST_SELECT =
  '*,profiles!student_id(full_name,roll_number,department_id,hostel_id),leave_categories(name),approval_steps(*),gate_passes(*)';
const DATA_ERROR =
  'DATA_ERROR: Campus data could not be loaded. Check migrations and connectivity.';
export function check<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(DATA_ERROR);
  return result.data as T;
}
/** Search text safe to place inside a PostgREST `or=(...)` filter. */
export function safeSearch(value: string | undefined) {
  return (value ?? '')
    .replace(/[^\p{L}\p{N}\s@._-]/gu, '')
    .trim()
    .slice(0, 80);
}
/** Ids of profiles matching a name, roll number or email. Bounded so filters stay small. */
export async function matchingProfileIds(db: SupabaseClient, search: string) {
  const rows = check<{ id: string }[]>(
    await db
      .from('profiles')
      .select('id')
      .or(`full_name.ilike.%${search}%,roll_number.ilike.%${search}%,email.ilike.%${search}%`)
      .limit(200)
  );
  return rows.map((r) => r.id);
}
/** An empty `in` list must match nothing, never fall through to "all rows". */
export function nonEmpty(ids: string[]) {
  return ids.length ? ids : ['00000000-0000-0000-0000-000000000000'];
}
export interface WorkspaceFilters {
  page?: number;
  search?: string;
  status?: string;
  type?: string;
  department?: string;
  hostel?: string;
  from?: string;
  to?: string;
  authority?: string;
  view?: string;
  /** Reference tables change rarely; the client asks for them only on first load or after edits. */
  reference?: boolean;
}
export async function loadWorkspace(role: Role, filters: WorkspaceFilters = {}) {
  const { db, profile, roles } = await identity(role);
  const workspace = emptyWorkspace();
  workspace.configured = true;
  workspace.profile = profile;
  workspace.roles = roles;
  workspace.page = filters.page ?? 1;
  const scoped = Boolean(filters.department || filters.hostel);
  let query = db
    .from('leave_requests')
    .select(
      scoped
        ? REQUEST_SELECT.replace('profiles!student_id(', 'profiles!student_id!inner(')
        : REQUEST_SELECT,
      { count: 'exact' }
    )
    .order('submitted_at', { ascending: false });
  const search = safeSearch(filters.search);
  if (search) {
    const ids = await matchingProfileIds(db, search);
    const ref = /^(?:CF-)?(\d+)$/i.exec(search);
    query = query.or(
      [
        `destination.ilike.%${search}%`,
        ...(ref ? [`reference.eq.${Number(ref[1])}`] : []),
        ...(ids.length ? [`student_id.in.(${ids.join(',')})`] : []),
      ].join(',')
    );
  }
  if (filters.view === 'approvals') {
    // Bounded by this approver's own open queue.
    const assigned = check<{ request_id: string }[]>(
      await db
        .from('approval_steps')
        .select('request_id')
        .eq('assigned_approver_id', profile.id)
        .eq('status', 'PENDING')
    );
    query = query.in('id', nonEmpty(assigned.map((s) => s.request_id)));
  }
  if (filters.view === 'emergency') query = query.eq('priority', 'EMERGENCY');
  // journey_complete is a computed field (migration 006), so no unbounded id list is needed.
  if (filters.view === 'history')
    query = query.or('status.in.(REJECTED,WITHDRAWN,CANCELLED),journey_complete.is.true');
  if (filters.status) query = query.eq('status', filters.status);
  if (filters.type) query = query.eq('leave_type', filters.type);
  if (filters.from) query = query.gte('submitted_at', filters.from);
  if (filters.to) query = query.lt('submitted_at', filters.to);
  if (filters.department) query = query.eq('profiles.department_id', filters.department);
  if (filters.hostel) query = query.eq('profiles.hostel_id', filters.hostel);
  if (filters.authority) {
    const steps = check<{ request_id: string }[]>(
      await db
        .from('approval_steps')
        .select('request_id')
        .eq('assigned_approver_id', filters.authority)
        .limit(1000)
    );
    query = query.in('id', nonEmpty([...new Set(steps.map((s) => s.request_id))]));
  }
  const offset = (workspace.page - 1) * REQUEST_PAGE_SIZE;
  const [requests, metrics] = await Promise.all([
    query.range(offset, offset + REQUEST_PAGE_SIZE - 1).returns<RawRequestRow[]>(),
    db.rpc('workspace_metrics'),
  ]);
  workspace.requests = check(requests).map(normalizeRequest);
  workspace.requestCount = requests.count ?? 0;
  const m = check<Record<string, number | string | null>>(metrics);
  workspace.metrics = {
    ...emptyMetrics,
    ...Object.fromEntries(
      Object.entries(m).map(([k, v]) => [
        k,
        k === 'revision' ? (v as string | null) : Number(v ?? 0),
      ])
    ),
  } as Metrics;
  if (filters.reference !== false) {
    const ref = await Promise.all([
      db.from('campus_gates').select('*').order('name').returns<Reference[]>(),
      db.from('leave_categories').select('*').order('name').returns<Reference[]>(),
      db.from('departments').select('*').order('name').returns<Reference[]>(),
      db.from('hostels').select('*').order('name').returns<Reference[]>(),
      db.from('rooms').select('*').order('name').limit(500).returns<Reference[]>(),
      db.from('workflow_policies').select('*').order('priority').limit(100).returns<Policy[]>(),
      db.from('institution_settings').select('*').single<Settings>(),
    ]);
    workspace.gates = check(ref[0]);
    workspace.categories = check(ref[1]);
    workspace.departments = check(ref[2]);
    workspace.hostels = check(ref[3]);
    workspace.rooms = check(ref[4]);
    workspace.policies = check(ref[5]);
    workspace.settings = check(ref[6]);
  }
  return workspace;
}
/** Keys returned only when reference data was requested. */
export const referenceKeys = [
  'gates',
  'categories',
  'departments',
  'hostels',
  'rooms',
  'policies',
  'settings',
] as const;
