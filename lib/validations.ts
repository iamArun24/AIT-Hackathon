import { z } from 'zod';
export const uuid = z.uuid();
export const requestSchema = z
  .object({
    leave_type: z.enum(['HOSTEL_LEAVE', 'ACADEMIC_OUTPASS']),
    category_id: uuid,
    reason: z.string().trim().min(10, 'Please give at least 10 characters of context.').max(2000),
    destination: z.string().trim().min(2).max(300),
    starts_at: z.iso.datetime({ offset: true }),
    expected_return_at: z.iso.datetime({ offset: true }),
    emergency_contact: z.string().max(30).optional(),
    emergency: z.boolean().default(false),
    idempotency_key: uuid,
  })
  .refine((v) => Date.parse(v.expected_return_at) > Date.parse(v.starts_at), {
    message: 'Return must be after departure.',
    path: ['expected_return_at'],
  });
export const decisionSchema = z
  .object({
    decision: z.enum(['APPROVED', 'REJECTED']),
    remarks: z.string().trim().max(2000).default(''),
  })
  .refine((v) => v.decision !== 'REJECTED' || v.remarks.length >= 3, {
    message: 'Please give a rejection reason.',
    path: ['remarks'],
  });
export const tokenSchema = z.object({
  token: z
    .string()
    .regex(/^[a-f0-9]{64}$/, 'Use the 64-character credential from the student’s QR.'),
});
export const gateSchema = tokenSchema.extend({
  gate_id: uuid,
  direction: z.enum(['EXIT', 'RETURN']),
  command_id: uuid,
});
export const extensionSchema = z.object({
  return_at: z.iso.datetime({ offset: true }),
  reason: z.string().trim().min(10).max(2000),
});
export const conditionsSchema = z
  .object({
    leave_type: z.enum(['HOSTEL_LEAVE', 'ACADEMIC_OUTPASS']).optional(),
    residency_type: z.enum(['HOSTELLER', 'DAY_SCHOLAR']).optional(),
    department_id: uuid.optional(),
    hostel_id: uuid.optional(),
    min_hours: z.number().nonnegative().optional(),
    max_hours: z.number().positive().optional(),
    emergency: z.boolean().optional(),
  })
  .strict()
  .refine(
    (v) => v.min_hours === undefined || v.max_hours === undefined || v.min_hours <= v.max_hours,
    { message: 'Maximum duration must be at least the minimum.' }
  );
export const policySchema = z
  .object({
    name: z.string().trim().min(3).max(100),
    priority: z.number().int().min(0).max(10000),
    conditions: conditionsSchema,
    stages: z
      .array(
        z.object({ stage: z.number().int().min(1).max(10), role: z.enum(['FACULTY', 'WARDEN']) })
      )
      .min(1)
      .max(10),
    active: z.boolean(),
  })
  .refine(
    (v) => {
      const set = new Set(v.stages.map((s) => s.stage));
      return (
        Math.min(...set) === 1 &&
        Math.max(...set) === set.size &&
        new Set(v.stages.map((s) => `${s.stage}:${s.role}`)).size === v.stages.length
      );
    },
    { message: 'Stages must start at 1 without gaps or duplicate roles in one stage.' }
  );
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour HH:MM times.');
const clockSetting = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Use 24-hour HH:MM times.')
  .transform((v) => v.slice(0, 5));
export const settingsSchema = z
  .object({
    timezone: z.string().min(1).max(100),
    max_days: z.number().int().min(1).max(365),
    token_seconds: z.number().int().min(30).max(300),
    emergency_contact_required: z.boolean(),
    blocked_dates: z.array(z.iso.date()).max(366),
    timetable_source: z.string().max(500).nullable(),
    reminder_minutes: z.number().int().min(0).max(1440),
    outpass_start_time: clockSetting.default('07:00'),
    outpass_end_time: clockSetting.default('22:00'),
  })
  .refine((v) => v.outpass_end_time > v.outpass_start_time, {
    message: 'Outpass end time must be after start time.',
    path: ['outpass_end_time'],
  });
export const loginSchema = z.object({ email: z.email(), password: z.string().min(8).max(200) });
export const adminSchemas = {
  department: z.object({ name: z.string().trim().min(2).max(100) }),
  hostel: z.object({ name: z.string().trim().min(2).max(100) }),
  gate: z.object({ name: z.string().trim().min(2).max(100) }),
  category: z.object({
    name: z.string().trim().min(2).max(100),
    sensitive: z.boolean().default(false),
  }),
  room: z.object({ name: z.string().trim().min(1).max(50), hostel_id: uuid }),
  role: z
    .object({
      user_id: uuid,
      role: z.enum(['STUDENT', 'FACULTY', 'WARDEN', 'GUARD', 'ADMIN']),
      scope_type: z.enum(['INSTITUTION', 'HOSTEL', 'DEPARTMENT', 'GATE']),
      scope_id: uuid.nullable(),
    })
    .refine((v) => (v.scope_type === 'INSTITUTION') === (v.scope_id === null), {
      message: 'Choose a matching scope.',
    }),
  disable_role: z.object({ id: uuid }),
  disable_assignment: z.object({ id: uuid }),
  assignment: z
    .object({
      approver_id: uuid,
      role: z.enum(['FACULTY', 'WARDEN']),
      student_id: uuid.nullable(),
      hostel_id: uuid.nullable(),
      department_id: uuid.nullable(),
    })
    .refine((v) => [v.student_id, v.hostel_id, v.department_id].filter(Boolean).length === 1, {
      message: 'Choose exactly one assignment scope.',
    }),
  profile: z.object({
    id: uuid,
    hostel_id: uuid.nullable(),
    department_id: uuid.nullable(),
    room_id: uuid.nullable(),
    residency_type: z.enum(['HOSTELLER', 'DAY_SCHOLAR']),
    account_status: z.enum(['ACTIVE', 'DISABLED']),
  }),
  toggle_policy: z.object({ id: uuid, active: z.boolean() }),
  toggle_gate: z.object({ id: uuid, active: z.boolean() }),
  toggle_category: z.object({ id: uuid, active: z.boolean() }),
};
export const lookupSchema = z.object({ query: z.string().trim().min(3).max(80) });
export const reassignSchema = z.object({
  kind: z.enum(['APPROVAL', 'EXTENSION']),
  step_id: uuid,
  approver_id: uuid,
  reason: z.string().trim().min(5).max(2000),
});
export const timetableRowSchema = z
  .object({
    department_id: uuid.nullable().optional(),
    year: z.number().int().min(1).max(8).nullable().optional(),
    section: z.string().trim().max(20).nullable().optional(),
    weekday: z.number().int().min(1).max(7),
    starts_at: time,
    ends_at: time,
    title: z.string().trim().min(2).max(120),
  })
  .refine((v) => v.ends_at > v.starts_at, { message: 'A class must end after it starts.' });
export const timetableSchema = z.discriminatedUnion('operation', [
  z.object({
    operation: z.literal('import'),
    payload: z.array(timetableRowSchema).min(1).max(500),
  }),
  z.object({ operation: z.literal('disable'), payload: z.object({ id: uuid }) }),
]);
export const inviteSchema = z
  .object({
    email: z.email().max(200),
    full_name: z.string().trim().min(2).max(100),
    role: z.enum(['STUDENT', 'FACULTY', 'WARDEN', 'GUARD', 'ADMIN']),
    scope_type: z.enum(['INSTITUTION', 'HOSTEL', 'DEPARTMENT', 'GATE']),
    scope_id: uuid.nullable(),
    roll_number: z.string().trim().max(40).nullable().optional(),
    residency_type: z.enum(['HOSTELLER', 'DAY_SCHOLAR']).default('DAY_SCHOLAR'),
    department_id: uuid.nullable().optional(),
    hostel_id: uuid.nullable().optional(),
    year: z.number().int().min(1).max(8).nullable().optional(),
    section: z.string().trim().max(20).nullable().optional(),
  })
  .refine((v) => (v.scope_type === 'INSTITUTION') === (v.scope_id === null), {
    message: 'Choose a matching scope.',
  })
  .refine((v) => v.residency_type !== 'HOSTELLER' || !!v.hostel_id, {
    message: 'A hostel resident needs a hostel.',
  });
