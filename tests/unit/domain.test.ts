import { describe, it, expect } from 'vitest';
import {
  matchesPolicy,
  overlaps,
  isOverdue,
  validMovement,
  nextStage,
  zonedParts,
  zonedToIso,
  defaultOutpassWindow,
  validateOutpassWindow,
} from '../../lib/domain';
import {
  requestSchema,
  policySchema,
  decisionSchema,
  gateSchema,
  adminSchemas,
  settingsSchema,
} from '../../lib/validations';
import { csvCell } from '../../lib/utils';
const student = {
  residency_type: 'HOSTELLER' as const,
  department_id: 'c45c198b-ac4b-4cda-bd27-097ed45a3ff2',
  hostel_id: 'ed2fa341-2411-43f7-ad60-52a9e7e9fc1b',
};
const valid = {
  leave_type: 'ACADEMIC_OUTPASS',
  category_id: crypto.randomUUID(),
  reason: 'An appointment in the city.',
  destination: 'City clinic',
  starts_at: '2026-10-16T10:00:00+05:30',
  expected_return_at: '2026-10-16T12:00:00+05:30',
  idempotency_key: crypto.randomUUID(),
};
describe('deterministic policies', () => {
  it('matches every structured condition', () =>
    expect(
      matchesPolicy(
        {
          leave_type: 'ACADEMIC_OUTPASS',
          residency_type: 'HOSTELLER',
          min_hours: 1,
          max_hours: 3,
          hostel_id: student.hostel_id,
          department_id: student.department_id,
          emergency: false,
        },
        student,
        'ACADEMIC_OUTPASS',
        2,
        false
      )
    ).toBe(true));
  it.each([
    { residency_type: 'DAY_SCHOLAR' as const },
    { leave_type: 'HOSTEL_LEAVE' as const },
    { min_hours: 3 },
    { max_hours: 1 },
    { emergency: true },
    { hostel_id: crypto.randomUUID() },
    { department_id: crypto.randomUUID() },
  ])('rejects a mismatched condition %j', (c) =>
    expect(matchesPolicy(c, student, 'ACADEMIC_OUTPASS', 2, false)).toBe(false)
  );
  it('allows unbounded conditions', () =>
    expect(matchesPolicy({}, student, 'HOSTEL_LEAVE', 24, true)).toBe(true));
  it('supports sequential and parallel groups without skipping', () => {
    expect(
      nextStage([
        { stage_number: 1, status: 'APPROVED' },
        { stage_number: 1, status: 'PENDING' },
        { stage_number: 2, status: 'WAITING' },
      ])
    ).toBe(1);
    expect(
      nextStage([
        { stage_number: 1, status: 'APPROVED' },
        { stage_number: 2, status: 'WAITING' },
      ])
    ).toBe(2);
    expect(nextStage([{ stage_number: 1, status: 'APPROVED' }])).toBeNull();
  });
});
describe('time and movement', () => {
  it('uses half-open intervals for overlap', () => {
    expect(
      overlaps('2026-10-16T10:00Z', '2026-10-16T12:00Z', '2026-10-16T11:00Z', '2026-10-16T13:00Z')
    ).toBe(true);
    expect(
      overlaps('2026-10-16T10:00Z', '2026-10-16T12:00Z', '2026-10-16T12:00Z', '2026-10-16T13:00Z')
    ).toBe(false);
  });
  it('handles timezone-equivalent ranges', () =>
    expect(
      overlaps(
        '2026-10-16T10:00+05:30',
        '2026-10-16T12:00+05:30',
        '2026-10-16T04:30Z',
        '2026-10-16T06:30Z'
      )
    ).toBe(true));
  it('overdue requires an actual exit', () => {
    const now = Date.parse('2026-10-16T12:00Z');
    expect(isOverdue('OUTSIDE', '2026-10-16T11:00Z', now)).toBe(true);
    expect(isOverdue('NOT_EXITED', '2026-10-16T11:00Z', now)).toBe(false);
    expect(isOverdue('RETURNED', '2026-10-16T11:00Z', now)).toBe(false);
  });
  it.each([
    ['NOT_EXITED', 'EXIT', true],
    ['NOT_EXITED', 'RETURN', false],
    ['OUTSIDE', 'EXIT', false],
    ['OUTSIDE', 'RETURN', true],
    ['RETURNED', 'EXIT', false],
    ['RETURNED', 'RETURN', false],
  ])('validates %s → %s', (s, d, v) => expect(validMovement(s, d)).toBe(v));
});
describe('server schemas', () => {
  it('accepts a valid request', () => expect(requestSchema.safeParse(valid).success).toBe(true));
  it.each([
    { expected_return_at: valid.starts_at },
    { reason: 'short' },
    { category_id: 'guess' },
    { starts_at: 'yesterday' },
  ])('rejects invalid input %j', (patch) =>
    expect(requestSchema.safeParse({ ...valid, ...patch }).success).toBe(false)
  );
  it('strips forged actors and statuses', () =>
    expect(
      requestSchema.parse({ ...valid, student_id: 'attacker', status: 'APPROVED' })
    ).not.toHaveProperty('status'));
  it('requires rejection remarks', () =>
    expect(decisionSchema.safeParse({ decision: 'REJECTED', remarks: '' }).success).toBe(false));
  it('rejects executable and unknown policy conditions', () =>
    expect(
      policySchema.safeParse({
        name: 'Invalid policy',
        priority: 1,
        active: true,
        conditions: { eval: 'return true' },
        stages: [{ stage: 1, role: 'WARDEN' }],
      }).success
    ).toBe(false));
  it('rejects skipped stages', () =>
    expect(
      policySchema.safeParse({
        name: 'Invalid policy',
        priority: 1,
        active: true,
        conditions: {},
        stages: [{ stage: 2, role: 'WARDEN' }],
      }).success
    ).toBe(false));
  it('accepts parallel stages', () =>
    expect(
      policySchema.safeParse({
        name: 'Parallel review',
        priority: 1,
        active: true,
        conditions: {},
        stages: [
          { stage: 1, role: 'WARDEN' },
          { stage: 1, role: 'FACULTY' },
        ],
      }).success
    ).toBe(true));
  it('requires high entropy token shape and idempotency', () =>
    expect(
      gateSchema.safeParse({ token: '123', gate_id: crypto.randomUUID(), direction: 'EXIT' })
        .success
    ).toBe(false));
  it('rejects role scope mismatch', () =>
    expect(
      adminSchemas.role.safeParse({
        user_id: crypto.randomUUID(),
        role: 'ADMIN',
        scope_type: 'INSTITUTION',
        scope_id: crypto.randomUUID(),
      }).success
    ).toBe(false));
  it('escapes CSV formula injection and quotes', () => {
    expect(csvCell('=SUM(A1)')).toBe('"\'=SUM(A1)"');
    expect(csvCell('a"b')).toBe('"a""b"');
  });
});
describe('same-day academic outpass window (07:00-22:00)', () => {
  it('converts institutional date and time accurately across UTC', () => {
    const iso = zonedToIso('2026-12-09', '09:00', 'Asia/Kolkata');
    expect(iso).toBe('2026-12-09T03:30:00.000Z');
    expect(zonedParts(iso, 'Asia/Kolkata')).toEqual({ date: '2026-12-09', time: '09:00' });
  });
  it('accepts a same-day outpass inside 07:00-22:00 IST', () => {
    const start = zonedToIso('2026-12-09', '07:00', 'Asia/Kolkata');
    const end = zonedToIso('2026-12-09', '22:00', 'Asia/Kolkata');
    expect(validateOutpassWindow(start, end, 'Asia/Kolkata', '07:00', '22:00')).toBeNull();
  });
  it('rejects before 07:00, after 22:00, and multi-day spans', () => {
    const early = zonedToIso('2026-12-09', '06:59', 'Asia/Kolkata');
    const noon = zonedToIso('2026-12-09', '12:00', 'Asia/Kolkata');
    const late = zonedToIso('2026-12-09', '22:01', 'Asia/Kolkata');
    const nextDay = zonedToIso('2026-12-10', '09:00', 'Asia/Kolkata');
    expect(validateOutpassWindow(early, noon, 'Asia/Kolkata')).toMatch(/07:00 and 22:00/);
    expect(validateOutpassWindow(noon, late, 'Asia/Kolkata')).toMatch(/07:00 and 22:00/);
    expect(validateOutpassWindow(noon, nextDay, 'Asia/Kolkata')).toMatch(/single day only/);
  });
  it('rolls default outpass slot to tomorrow morning when past 21:45 IST', () => {
    const nightUtc = Date.parse('2026-12-08T17:30:00Z'); // 23:00 IST
    expect(defaultOutpassWindow(nightUtc, 'Asia/Kolkata', '07:00', '22:00')).toEqual({
      date: '2026-12-09',
      startTime: '07:00',
      endTime: '09:00',
    });
  });
  it('validates outpass window in settingsSchema', () => {
    const base = {
      timezone: 'Asia/Kolkata',
      max_days: 14,
      token_seconds: 90,
      emergency_contact_required: false,
      blocked_dates: [],
      timetable_source: null,
      reminder_minutes: 30,
    };
    expect(settingsSchema.parse(base)).toMatchObject({
      outpass_start_time: '07:00',
      outpass_end_time: '22:00',
    });
    expect(
      settingsSchema.safeParse({
        ...base,
        outpass_start_time: '22:00',
        outpass_end_time: '07:00',
      }).success
    ).toBe(false);
  });
});
