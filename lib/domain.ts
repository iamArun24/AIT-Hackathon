import type { Conditions, Profile } from './types';
export function matchesPolicy(
  c: Conditions,
  student: Pick<Profile, 'residency_type' | 'department_id' | 'hostel_id'>,
  kind: string,
  hours: number,
  emergency: boolean
) {
  return (
    (!c.leave_type || c.leave_type === kind) &&
    (!c.residency_type || c.residency_type === student.residency_type) &&
    (!c.department_id || c.department_id === student.department_id) &&
    (!c.hostel_id || c.hostel_id === student.hostel_id) &&
    (c.min_hours === undefined || hours >= c.min_hours) &&
    (c.max_hours === undefined || hours <= c.max_hours) &&
    (c.emergency === undefined || c.emergency === emergency)
  );
}
export function overlaps(a: string, b: string, c: string, d: string) {
  return Date.parse(a) < Date.parse(d) && Date.parse(c) < Date.parse(b);
}
export function isOverdue(movement: string, deadline: string, now = Date.now()) {
  return movement === 'OUTSIDE' && Date.parse(deadline) < now;
}
export type PassState =
  'UPCOMING' | 'READY' | 'EXPIRED' | 'OUTSIDE' | 'OVERDUE' | 'REVOKED' | 'COMPLETED';
/**
 * Mirrors issue_qr/verify_gate. Physical movement wins over status: a student recorded OUTSIDE
 * can always return, even after the deadline or a revocation. An unused pass past its window is
 * EXPIRED and can neither generate a credential nor count as active.
 */
export function passState(
  p: { movement: string; pass_status: string; valid_from: string; valid_until: string },
  now = Date.now()
): PassState {
  if (p.movement === 'RETURNED' || p.pass_status === 'COMPLETED') return 'COMPLETED';
  if (p.movement === 'OUTSIDE') return Date.parse(p.valid_until) < now ? 'OVERDUE' : 'OUTSIDE';
  if (p.pass_status === 'REVOKED') return 'REVOKED';
  if (Date.parse(p.valid_until) < now) return 'EXPIRED';
  if (Date.parse(p.valid_from) > now) return 'UPCOMING';
  return 'READY';
}
export function canIssueCredential(state: PassState) {
  return state === 'READY' || state === 'UPCOMING' || state === 'OUTSIDE' || state === 'OVERDUE';
}
export function countsAsActive(state: PassState) {
  return canIssueCredential(state);
}
/** request_extension rejects revoked passes, completed journeys and unused expired passes. */
export function canRequestExtension(
  pass: Parameters<typeof passState>[0] | null,
  now = Date.now()
) {
  if (!pass || pass.pass_status === 'REVOKED') return false;
  return canIssueCredential(passState(pass, now));
}
export function validMovement(movement: string, direction: string) {
  return (
    (movement === 'NOT_EXITED' && direction === 'EXIT') ||
    (movement === 'OUTSIDE' && direction === 'RETURN')
  );
}
export function nextStage(steps: { stage_number: number; status: string }[]) {
  const pending = steps.filter((s) => s.status !== 'APPROVED');
  return pending.length ? Math.min(...pending.map((s) => s.stage_number)) : null;
}
export const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const time = /^([01]\d|2[0-3]):[0-5]\d$/;
export const DEFAULT_OUTPASS_START = '07:00';
export const DEFAULT_OUTPASS_END = '22:00';
export function normalizeClockTime(value: string | null | undefined, fallback: string) {
  const short = (value ?? '').trim().slice(0, 5);
  return time.test(short) ? short : fallback;
}
function toMinutes(hhmm: string) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}
function fromMinutes(total: number) {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
/** Extracts YYYY-MM-DD and HH:MM in the institutional timezone using 24-hour h23 numbering. */
export function zonedParts(value: string | number | Date, timeZone = 'Asia/Kolkata') {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(value));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${get('hour')}:${get('minute')}`,
  };
}
/** Converts a calendar date + HH:MM in `timeZone` to an exact UTC ISO string. */
export function zonedToIso(date: string, hhmm: string, timeZone = 'Asia/Kolkata') {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  const targetUtc = Date.UTC(y, m - 1, d, hh, mm);
  let guess = targetUtc;
  for (let i = 0; i < 2; i++) {
    const p = zonedParts(guess, timeZone);
    const [py, pm, pd] = p.date.split('-').map(Number);
    const [ph, pmin] = p.time.split(':').map(Number);
    const diff = Date.UTC(py, pm - 1, pd, ph, pmin) - targetUtc;
    guess -= diff;
  }
  return new Date(guess).toISOString();
}
/** Default same-day outpass slot inside [startTime, endTime] in the college timezone. */
export function defaultOutpassWindow(
  nowMs = Date.now(),
  timeZone = 'Asia/Kolkata',
  startTime = DEFAULT_OUTPASS_START,
  endTime = DEFAULT_OUTPASS_END
) {
  const minT = normalizeClockTime(startTime, DEFAULT_OUTPASS_START);
  const maxT = normalizeClockTime(endTime, DEFAULT_OUTPASS_END);
  const minMins = toMinutes(minT);
  const maxMins = toMinutes(maxT);
  const nowParts = zonedParts(nowMs, timeZone);
  const nowMins = toMinutes(nowParts.time);
  const rounded = Math.ceil(nowMins / 15) * 15;
  // If less than 15 minutes remain in today's college outpass window, default to tomorrow morning.
  const useTomorrow = rounded > maxMins - 15;
  const date = useTomorrow
    ? zonedParts(nowMs + 86_400_000, timeZone).date
    : nowParts.date;
  const startMins = useTomorrow ? minMins : Math.max(minMins, rounded);
  const endMins = Math.min(maxMins, Math.max(startMins + 15, startMins + 120));
  return {
    date,
    startTime: fromMinutes(startMins),
    endTime: fromMinutes(endMins),
  };
}
/** Validates same-day + institutional college window (default 07:00–22:00) for ACADEMIC_OUTPASS. */
export function validateOutpassWindow(
  startsAtIso: string,
  returnAtIso: string,
  timeZone = 'Asia/Kolkata',
  startTime = DEFAULT_OUTPASS_START,
  endTime = DEFAULT_OUTPASS_END
) {
  const sMs = Date.parse(startsAtIso);
  const eMs = Date.parse(returnAtIso);
  if (Number.isNaN(sMs) || Number.isNaN(eMs) || eMs <= sMs)
    return 'Return must be later than departure.';
  const minT = normalizeClockTime(startTime, DEFAULT_OUTPASS_START);
  const maxT = normalizeClockTime(endTime, DEFAULT_OUTPASS_END);
  const start = zonedParts(sMs, timeZone);
  const end = zonedParts(eMs, timeZone);
  if (start.date !== end.date)
    return 'Academic outpass is valid for a single day only. Departure and return must be on the same date.';
  if (start.time < minT || end.time > maxT)
    return `Academic outpass is allowed only between ${minT} and ${maxT} (${timeZone}).`;
  return null;
}
/**
 * Parses "weekday,start,end,title[,department][,year][,section]" lines. Weekday is 1–7 (Monday = 1)
 * or a three-letter name; department is matched by name.
 */
export function parseTimetable(text: string, departments: { id: string; name: string }[]) {
  const rows: Record<string, unknown>[] = [];
  const problems: string[] = [];
  text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .forEach((line, i) => {
      const [day, start, end, title, dept, year, section] = line.split(',').map((c) => c.trim());
      const named = weekdays.findIndex(
        (w) => w.toLowerCase() === (day ?? '').slice(0, 3).toLowerCase()
      );
      const weekday = named >= 0 ? named + 1 : Number(day);
      const department = dept
        ? departments.find((d) => d.name.toLowerCase() === dept.toLowerCase())
        : null;
      if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7)
        problems.push(`Line ${i + 1}: weekday must be 1–7 or Mon–Sun.`);
      else if (!time.test(start ?? '') || !time.test(end ?? ''))
        problems.push(`Line ${i + 1}: use 24-hour HH:MM start and end times.`);
      else if (end <= start) problems.push(`Line ${i + 1}: a class must end after it starts.`);
      else if (!title || title.length < 2) problems.push(`Line ${i + 1}: add a class title.`);
      else if (year && !/^[1-8]$/.test(year)) problems.push(`Line ${i + 1}: year must be 1–8.`);
      else if (dept && !department) problems.push(`Line ${i + 1}: unknown department “${dept}”.`);
      else
        rows.push({
          weekday,
          starts_at: start,
          ends_at: end,
          title,
          department_id: department?.id ?? null,
          year: year ? Number(year) : null,
          section: section || null,
        });
    });
  return { rows, problems };
}
