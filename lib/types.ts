export const roles = ['STUDENT', 'FACULTY', 'WARDEN', 'GUARD', 'ADMIN'] as const;
export type Role = (typeof roles)[number];
export interface Profile {
  id: string;
  full_name: string;
  email: string;
  roll_number: string | null;
  department_id: string | null;
  hostel_id: string | null;
  room_id: string | null;
  residency_type: 'HOSTELLER' | 'DAY_SCHOLAR';
  year: number | null;
  section: string | null;
  photo_url: string | null;
  phone: string | null;
  account_status: string;
}
export interface RoleAssignment {
  id: string;
  user_id: string;
  role: Role;
  scope_type: string;
  scope_id: string | null;
  active: boolean;
}
export interface Reference {
  id: string;
  name: string;
  active?: boolean;
  sensitive?: boolean;
  hostel_id?: string;
}
export interface Policy {
  id: string;
  name: string;
  version: number;
  priority: number;
  conditions: Conditions;
  stages: Stage[];
  active: boolean;
  created_at: string;
}
export interface Conditions {
  leave_type?: 'HOSTEL_LEAVE' | 'ACADEMIC_OUTPASS';
  residency_type?: 'HOSTELLER' | 'DAY_SCHOLAR';
  department_id?: string;
  hostel_id?: string;
  min_hours?: number;
  max_hours?: number;
  emergency?: boolean;
}
export interface Stage {
  stage: number;
  role: 'FACULTY' | 'WARDEN';
}
export interface Step {
  id: string;
  request_id: string;
  stage_number: number;
  approver_role: 'FACULTY' | 'WARDEN';
  assigned_approver_id: string;
  status: string;
  decision_remarks: string | null;
  activated_at: string | null;
  decided_at: string | null;
}
export interface Pass {
  id: string;
  request_id: string;
  student_id: string;
  pass_status: string;
  movement: string;
  valid_from: string;
  valid_until: string;
  issued_at: string;
  student?: { full_name: string; roll_number: string | null } | null;
  request?: {
    reference: number;
    leave_type: string;
    profiles?: { full_name: string; roll_number: string | null } | null;
  } | null;
}
export interface RequestRow {
  id: string;
  reference: number;
  student_id: string;
  leave_type: string;
  category_id: string;
  reason: string;
  destination: string;
  starts_at: string;
  expected_return_at: string;
  status: string;
  priority: string;
  submitted_at: string;
  updated_at: string;
  policy_version: number;
  policy_snapshot: Policy;
  profiles: Pick<Profile, 'full_name' | 'roll_number' | 'department_id' | 'hostel_id'> | null;
  leave_categories: { name: string } | null;
  approval_steps: Step[];
  /** One-to-one: gate_passes.request_id is unique, so PostgREST embeds an object or null. */
  gate_pass: Pass | null;
  leave_extensions?: Extension[];
  request_attachments?: Attachment[];
}
/** Shape PostgREST actually returns before normalization (see lib/relations.ts). */
export type RawRequestRow = Omit<
  RequestRow,
  'gate_pass' | 'approval_steps' | 'leave_extensions' | 'request_attachments'
> & {
  gate_passes?: Pass | Pass[] | null;
  approval_steps?: Step[] | null;
  leave_extensions?: RawExtension[] | null;
  request_attachments?: Attachment[] | null;
};
export interface Attachment {
  id: string;
  request_id: string;
  file_name: string;
  content_type: string;
  size_bytes: number;
  created_at: string;
}
export interface Notification {
  id: string;
  title: string;
  message: string;
  related_entity_id: string | null;
  read_at: string | null;
  created_at: string;
}
export interface GateEvent {
  id: string;
  pass_id: string;
  student_id: string;
  guard_id: string;
  gate_id: string;
  direction: string;
  recorded_at: string;
  late: boolean;
  student?: { full_name: string; roll_number: string | null } | null;
  gate?: { name: string } | null;
}
export interface ExtensionStep {
  id: string;
  extension_id: string;
  stage_number: number;
  approver_role: 'FACULTY' | 'WARDEN';
  assigned_approver_id: string;
  status: string;
  decision_remarks: string | null;
  activated_at: string | null;
  decided_at: string | null;
}
export interface Extension {
  id: string;
  request_id: string;
  requested_return_at: string;
  reason: string;
  status: string;
  /** Legacy single reviewer; new extensions route through extension_steps. */
  assigned_approver_id: string | null;
  remarks: string | null;
  created_at: string;
  decided_at: string | null;
  policy_version: number | null;
  policy_snapshot: Policy | null;
  total_hours: number | null;
  extension_steps: ExtensionStep[];
  request?: {
    reference: number;
    leave_type: string;
    student: { full_name: string; roll_number: string | null } | null;
  } | null;
}
export type RawExtension = Omit<Extension, 'extension_steps'> & {
  extension_steps?: ExtensionStep[] | null;
};
export interface Audit {
  id: string;
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  occurred_at: string;
  explanation: string | null;
  previous_state: unknown;
  new_state: unknown;
  actor?: { full_name: string } | null;
}
export interface Assignment {
  id: string;
  approver_id: string;
  role: string;
  student_id: string | null;
  hostel_id: string | null;
  department_id: string | null;
  active: boolean;
  created_at?: string;
  approver?: { full_name: string } | null;
  student?: { full_name: string; roll_number: string | null } | null;
  hostel?: { name: string } | null;
  department?: { name: string } | null;
}
export interface Settings {
  timezone: string;
  max_days: number;
  token_seconds: number;
  emergency_contact_required: boolean;
  blocked_dates: string[];
  timetable_source: string | null;
  reminder_minutes: number;
  outpass_start_time: string;
  outpass_end_time: string;
}
export interface Metrics {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
  active: number;
  outside: number;
  overdue: number;
  actionable: number;
  /** Issued passes whose window closed without an exit. Never counted as active. */
  expired: number;
  /** Open extension steps assigned to the caller. */
  extensions: number;
  unread: number;
  /** Latest change marker; dependent views refetch when it moves. */
  revision: string | null;
}
export interface Workspace {
  configured: boolean;
  profile: Profile | null;
  roles: RoleAssignment[];
  requests: RequestRow[];
  requestCount: number;
  page: number;
  gates: Reference[];
  categories: Reference[];
  departments: Reference[];
  hostels: Reference[];
  rooms: Reference[];
  policies: Policy[];
  settings: Settings;
  metrics: Metrics;
}
export interface Verification {
  pass_id: string;
  student_name: string;
  roll_number: string;
  photo_url: string | null;
  category: string;
  movement: string;
  pass_status: string;
  valid_from: string;
  valid_until: string;
  token_expires_at: string;
  late: boolean;
  action: 'EXIT' | 'RETURN';
}
export interface PersonRow extends Profile {
  user_roles: RoleAssignment[];
}
export interface Paged<T> {
  rows: T[];
  count: number;
  page: number;
  size: number;
}
export interface GuardMatch {
  pass_id: string;
  student_name: string;
  roll_number: string | null;
  photo_url: string | null;
  category: string;
  movement: string;
  pass_status: string;
  valid_from: string;
  valid_until: string;
  late: boolean;
  next_action: 'EXIT' | 'RETURN' | null;
}
export interface TimetableConflict {
  date: string;
  title: string;
  starts_at: string;
  ends_at: string;
}
/** Every paginated list served by /api/list/[kind]. */
export const listKinds = [
  'people',
  'directory',
  'assignments',
  'events',
  'extensions',
  'notifications',
  'audit',
  'outside',
  'overdue',
  'passes',
  'timetable',
] as const;
export type ListKind = (typeof listKinds)[number];
/** Minimal profile returned by the `directory` list, enough for pickers and policy previews. */
export type DirectoryPerson = Pick<
  Profile,
  | 'id'
  | 'full_name'
  | 'email'
  | 'roll_number'
  | 'department_id'
  | 'hostel_id'
  | 'residency_type'
  | 'year'
  | 'section'
  | 'account_status'
>;
export interface TimetableBlock {
  id: string;
  department_id: string | null;
  year: number | null;
  section: string | null;
  weekday: number;
  starts_at: string;
  ends_at: string;
  title: string;
  active: boolean;
}
export interface Diagnostics {
  active_admins: number;
  active_students: number;
  students_checked: number;
  active_policies: number;
  active_gates: number;
  active_categories: number;
  gates_without_guard: string[];
  hostels_without_warden: string[];
  assignments_without_role: number;
  students_without_faculty_route: { id: string; name: string; problem: string }[];
  hostellers_without_warden_route: { id: string; name: string; problem: string }[];
  demo_records: number;
  schema_version: string;
}
