import { z } from 'zod';
import { identity } from '@/lib/auth';
import { fail, ok, sameOrigin, jsonBody } from '@/lib/api';
import { loadWorkspace, referenceKeys } from '@/lib/workspace';
import { normalizeRequest } from '@/lib/relations';
import type { RawRequestRow } from '@/lib/types';
import {
  adminSchemas,
  decisionSchema,
  lookupSchema,
  reassignSchema,
  timetableSchema,
  extensionSchema,
  gateSchema,
  policySchema,
  requestSchema,
  settingsSchema,
  tokenSchema,
  uuid,
} from '@/lib/validations';
import { roles } from '@/lib/types';
export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ path: string[] }> };
export async function GET(request: Request, { params }: Context) {
  try {
    const { path } = await params;
    const { db } = await identity();
    const url = new URL(request.url);
    if (path[0] === 'workspace') {
      const role = z.enum(roles).parse(url.searchParams.get('role'));
      const params = Object.fromEntries(url.searchParams);
      const page = z.coerce.number().int().min(1).max(100000).default(1).parse(params.page);
      for (const key of ['department', 'hostel', 'authority'])
        if (params[key]) uuid.parse(params[key]);
      for (const key of ['from', 'to'])
        if (params[key]) z.iso.datetime({ offset: true }).parse(params[key]);
      const reference = params.reference !== '0';
      const workspace = await loadWorkspace(role, { ...params, page, reference });
      // Without reference data the client keeps what it already has; omit the empty defaults.
      if (!reference)
        for (const key of referenceKeys) delete (workspace as Partial<typeof workspace>)[key];
      return ok(workspace);
    }
    if (path[0] === 'admin' && path[1] === 'diagnostics' && path.length === 2) {
      const { data, error } = await db.rpc('setup_diagnostics');
      if (error) throw new Error(error.message);
      return ok(data);
    }
    if (path[0] === 'requests' && path.length === 2) {
      const id = uuid.parse(path[1]);
      const { data, error } = await db
        .from('leave_requests')
        .select(
          '*,profiles!student_id(full_name,roll_number,department_id,hostel_id),leave_categories(name),approval_steps(*),gate_passes(*),leave_extensions(*,extension_steps(*)),request_attachments(id,request_id,file_name,content_type,size_bytes,created_at)'
        )
        .eq('id', id)
        .single<RawRequestRow>();
      if (error || !data) throw new Error('NOT_FOUND: Request is unavailable.');
      return ok(normalizeRequest(data));
    }
    if (path[0] === 'requests' && path[2] === 'timetable' && path.length === 3) {
      const { data, error } = await db.rpc('request_timetable_conflicts', {
        request: uuid.parse(path[1]),
      });
      if (error) throw new Error(error.message);
      return ok(data ?? []);
    }
    throw new Error('NOT_FOUND: Endpoint not found.');
  } catch (error) {
    return fail(error);
  }
}
export async function POST(request: Request, { params }: Context) {
  try {
    sameOrigin(request);
    const { path } = await params;
    const { db } = await identity();
    const body = await jsonBody(request);
    let name = '';
    let args: Record<string, unknown> = {};
    if (path.length === 1 && path[0] === 'requests') {
      name = 'submit_request';
      args = { payload: requestSchema.parse(body) };
    } else if (path[0] === 'requests' && path[2] === 'withdraw') {
      name = 'withdraw_request';
      args = { request: uuid.parse(path[1]) };
    } else if (path[0] === 'requests' && path[2] === 'extension') {
      const b = extensionSchema.parse(body);
      name = 'request_extension';
      args = { request: uuid.parse(path[1]), return_at: b.return_at, reason_text: b.reason };
    } else if (path[0] === 'approvals' && path[2] === 'decision') {
      const b = decisionSchema.parse(body);
      name = 'decide_approval';
      args = { step: uuid.parse(path[1]), decision: b.decision, remarks: b.remarks };
    } else if (path[0] === 'extensions' && path[2] === 'decision') {
      const b = decisionSchema.parse(body);
      name = 'decide_extension';
      args = { extension: uuid.parse(path[1]), decision: b.decision, remarks_text: b.remarks };
    } else if (path[0] === 'passes' && path[2] === 'qr-token') {
      name = 'issue_qr';
      args = { pass: uuid.parse(path[1]) };
    } else if (path[0] === 'passes' && path[2] === 'revoke') {
      name = 'revoke_pass';
      args = {
        pass: uuid.parse(path[1]),
        reason_text: z.object({ reason: z.string().trim().min(5).max(2000) }).parse(body).reason,
      };
    } else if (path[0] === 'gate' && path[1] === 'verify') {
      name = 'guard_verify_limited';
      args = { credential: tokenSchema.parse(body).token };
    } else if (path[0] === 'gate' && path[1] === 'confirm') {
      const b = gateSchema.parse(body);
      name = 'guard_confirm_limited';
      args = {
        credential: b.token,
        gate: b.gate_id,
        direction: b.direction,
        command: b.command_id,
      };
    } else if (path[0] === 'gate' && path[1] === 'lookup') {
      name = 'guard_lookup';
      args = { query: lookupSchema.parse(body).query };
    } else if (path[0] === 'notifications' && path[1] === 'read-all') {
      name = 'mark_all_notifications';
    } else if (path[0] === 'notifications' && path[2] === 'read') {
      name = 'mark_notification';
      args = { notification: uuid.parse(path[1]) };
    } else if (path[0] === 'profile') {
      const b = z
        .object({ full_name: z.string().trim().min(2).max(100), phone: z.string().max(30) })
        .parse(body);
      name = 'update_profile';
      args = { name_text: b.full_name, phone_text: b.phone };
    } else if (path[0] === 'admin' && path[1] === 'policies') {
      name = 'admin_policy';
      args = { payload: policySchema.parse(body) };
    } else if (path[0] === 'admin' && path[1] === 'settings') {
      name = 'admin_settings';
      args = { payload: settingsSchema.parse(body) };
    } else if (path[0] === 'admin' && path[1] === 'reassign') {
      const b = reassignSchema.parse(body);
      name = 'admin_reassign';
      args = { kind: b.kind, step: b.step_id, approver: b.approver_id, reason_text: b.reason };
    } else if (path[0] === 'admin' && path[1] === 'timetable') {
      const b = timetableSchema.parse(body);
      name = 'admin_timetable';
      args = { operation: b.operation, payload: b.payload };
    } else if (path[0] === 'admin' && path[1] === 'manage') {
      const b = z
        .object({
          operation: z.enum(
            Object.keys(adminSchemas) as [
              keyof typeof adminSchemas,
              ...(keyof typeof adminSchemas)[],
            ]
          ),
          payload: z.unknown(),
        })
        .parse(body);
      name = 'admin_manage';
      args = { operation: b.operation, payload: adminSchemas[b.operation].parse(b.payload) };
    } else throw new Error('NOT_FOUND: Endpoint not found.');
    const { data, error } = await db.rpc(name, args);
    if (error) throw new Error(error.message);
    if (data && typeof data === 'object' && 'error' in data) throw new Error(String(data.error));
    return ok(data);
  } catch (error) {
    return fail(error);
  }
}
