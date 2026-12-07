import type { Extension, RawExtension, RawRequestRow, RequestRow } from './types';
/**
 * PostgREST embeds a one-to-one relation (unique foreign key) as an object or null and a
 * one-to-many relation as an array. These helpers accept either shape so a schema change or an
 * older cached response can never turn `undefined.length` into a crash.
 */
export function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}
export function many<T>(value: T | T[] | null | undefined): T[] {
  if (Array.isArray(value)) return value;
  return value == null ? [] : [value];
}
export function normalizeExtension(raw: RawExtension): Extension {
  return { ...raw, extension_steps: many(raw.extension_steps) };
}
export function normalizeRequest(raw: RawRequestRow): RequestRow {
  const { gate_passes, approval_steps, leave_extensions, request_attachments, ...rest } = raw;
  return {
    ...rest,
    gate_pass: one(gate_passes),
    approval_steps: many(approval_steps),
    leave_extensions: many(leave_extensions).map(normalizeExtension),
    request_attachments: many(request_attachments),
  };
}
