import { describe, it, expect } from 'vitest';
import { one, many, normalizeRequest } from '../../lib/relations';
import {
  passState,
  canIssueCredential,
  countsAsActive,
  canRequestExtension,
  parseTimetable,
} from '../../lib/domain';
import { checkAttachment } from '../../lib/attachments';
import { inviteSchema, timetableSchema } from '../../lib/validations';
import type { RawRequestRow, Pass } from '../../lib/types';
const now = Date.parse('2026-10-17T12:00:00Z');
const hour = 3600_000;
const pass = (over: Partial<Pass> = {}): Pass => ({
  id: crypto.randomUUID(),
  request_id: crypto.randomUUID(),
  student_id: crypto.randomUUID(),
  pass_status: 'ISSUED',
  movement: 'NOT_EXITED',
  valid_from: new Date(now - hour).toISOString(),
  valid_until: new Date(now + hour).toISOString(),
  issued_at: new Date(now - 2 * hour).toISOString(),
  ...over,
});
describe('PostgREST relation shapes', () => {
  it('treats a one-to-one embed as object or null', () => {
    const p = pass();
    expect(one(p)).toBe(p);
    expect(one([p])).toBe(p);
    expect(one(null)).toBeNull();
    expect(one(undefined)).toBeNull();
    expect(one([])).toBeNull();
  });
  it('treats a one-to-many embed as an array', () => {
    expect(many(null)).toEqual([]);
    expect(many({ a: 1 })).toEqual([{ a: 1 }]);
    expect(many([1, 2])).toEqual([1, 2]);
  });
  it('normalizes pending (null), approved (object) and legacy (array) pass payloads', () => {
    const base = { id: 'r', approval_steps: null } as unknown as RawRequestRow;
    const p = pass();
    expect(normalizeRequest({ ...base, gate_passes: null }).gate_pass).toBeNull();
    expect(normalizeRequest({ ...base, gate_passes: p }).gate_pass).toBe(p);
    expect(normalizeRequest({ ...base, gate_passes: [p] }).gate_pass).toBe(p);
    const n = normalizeRequest(base);
    expect(n.approval_steps).toEqual([]);
    expect(n.leave_extensions).toEqual([]);
    expect(n.request_attachments).toEqual([]);
    expect('gate_passes' in n).toBe(false);
  });
  it('gives every extension a steps array', () => {
    const base = {
      id: 'r',
      leave_extensions: [{ id: 'e', extension_steps: null }],
    } as unknown as RawRequestRow;
    expect(normalizeRequest(base).leave_extensions?.[0].extension_steps).toEqual([]);
  });
});
describe('pass state mirrors issue_qr and gate rules', () => {
  it('ready within the window', () => {
    expect(passState(pass(), now)).toBe('READY');
    expect(canIssueCredential('READY')).toBe(true);
  });
  it('upcoming before the window still allows a credential', () =>
    expect(
      passState(
        pass({
          valid_from: new Date(now + hour).toISOString(),
          valid_until: new Date(now + 2 * hour).toISOString(),
        }),
        now
      )
    ).toBe('UPCOMING'));
  it('an unused pass past its window is expired, not active', () => {
    const state = passState(pass({ valid_until: new Date(now - 1).toISOString() }), now);
    expect(state).toBe('EXPIRED');
    expect(canIssueCredential(state)).toBe(false);
    expect(countsAsActive(state)).toBe(false);
  });
  it('an outside student past the deadline is overdue and can still return', () => {
    const state = passState(
      pass({
        movement: 'OUTSIDE',
        pass_status: 'ACTIVE',
        valid_until: new Date(now - hour).toISOString(),
      }),
      now
    );
    expect(state).toBe('OVERDUE');
    expect(canIssueCredential(state)).toBe(true);
  });
  it('revocation never strands a student outside', () => {
    expect(passState(pass({ pass_status: 'REVOKED' }), now)).toBe('REVOKED');
    expect(passState(pass({ pass_status: 'REVOKED', movement: 'OUTSIDE' }), now)).toBe('OUTSIDE');
  });
  it('a returned pass is complete', () =>
    expect(passState(pass({ movement: 'RETURNED', pass_status: 'COMPLETED' }), now)).toBe(
      'COMPLETED'
    ));
});
describe('extension eligibility mirrors request_extension', () => {
  it('requires a pass', () => expect(canRequestExtension(null, now)).toBe(false));
  it('allows an active or overdue journey', () => {
    expect(canRequestExtension(pass(), now)).toBe(true);
    expect(
      canRequestExtension(
        pass({ movement: 'OUTSIDE', valid_until: new Date(now - hour).toISOString() }),
        now
      )
    ).toBe(true);
  });
  it('refuses revoked, expired-unused and completed passes', () => {
    expect(canRequestExtension(pass({ pass_status: 'REVOKED', movement: 'OUTSIDE' }), now)).toBe(
      false
    );
    expect(canRequestExtension(pass({ valid_until: new Date(now - 1).toISOString() }), now)).toBe(
      false
    );
    expect(canRequestExtension(pass({ movement: 'RETURNED', pass_status: 'COMPLETED' }), now)).toBe(
      false
    );
  });
});
describe('timetable import parsing', () => {
  const departments = [{ id: crypto.randomUUID(), name: 'Computer Science' }];
  it('accepts numeric and named weekdays with optional audience', () => {
    const { rows, problems } = parseTimetable(
      '# comment\n1, 09:00, 10:00, Data Structures\nTue,14:00,15:30,Lab,computer science,2,A\n',
      departments
    );
    expect(problems).toEqual([]);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({
      weekday: 2,
      department_id: departments[0].id,
      year: 2,
      section: 'A',
    });
    expect(timetableSchema.safeParse({ operation: 'import', payload: rows }).success).toBe(true);
  });
  it('reports each invalid line instead of importing partial data', () => {
    const { problems } = parseTimetable(
      '9,09:00,10:00,X class\nMon,9am,10:00,Late\nMon,11:00,10:00,Backwards\nMon,09:00,10:00,Ghost,History\nMon,09:00,10:00,Year,,9',
      departments
    );
    expect(problems).toHaveLength(5);
  });
});
describe('attachment content checks', () => {
  const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);
  it('accepts a real PDF', () => expect(checkAttachment('application/pdf', pdf)).toBeNull());
  it('rejects a renamed file whose bytes do not match', () =>
    expect(checkAttachment('image/png', pdf)).toMatch(/does not match/));
  it('rejects unsupported types and empty files', () => {
    expect(checkAttachment('application/x-msdownload', pdf)).toMatch(/PDF, PNG or JPEG/);
    expect(checkAttachment('application/pdf', new Uint8Array())).toMatch(/between/);
  });
});
describe('invitation input', () => {
  const base = {
    email: 'new.student@college.edu',
    full_name: 'New Student',
    role: 'STUDENT',
    scope_type: 'INSTITUTION',
    scope_id: null,
  };
  it('accepts an institution-scoped day scholar', () =>
    expect(inviteSchema.safeParse(base).success).toBe(true));
  it('requires a hostel for residents', () =>
    expect(inviteSchema.safeParse({ ...base, residency_type: 'HOSTELLER' }).success).toBe(false));
  it('rejects a scope type without a location', () =>
    expect(inviteSchema.safeParse({ ...base, scope_type: 'HOSTEL' }).success).toBe(false));
});
