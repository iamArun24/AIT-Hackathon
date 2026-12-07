import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
export function ok(data: unknown, message = 'Operation completed') {
  return NextResponse.json(
    { success: true, data, message },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
}
export function fail(error: unknown) {
  if (error instanceof ZodError)
    return NextResponse.json(
      {
        success: false,
        error: { code: 'VALIDATION_ERROR', message: error.issues.map((i) => i.message).join(' ') },
      },
      { status: 422, headers: { 'Cache-Control': 'no-store' } }
    );
  const message = error instanceof Error ? error.message : 'An unexpected error occurred.';
  const matched = /^([A-Z_]+):\s*(.*)$/s.exec(message);
  const code = matched?.[1] ?? 'INTERNAL_ERROR';
  const status =
    code === 'UNAUTHORIZED'
      ? 401
      : code === 'FORBIDDEN'
        ? 403
        : code === 'NOT_FOUND'
          ? 404
          : code === 'RATE_LIMITED'
            ? 429
            : ['SETUP_REQUIRED', 'DATA_ERROR', 'INTERNAL_ERROR'].includes(code)
              ? 503
              : 409;
  return NextResponse.json(
    {
      success: false,
      error: {
        code,
        message:
          matched?.[2] ??
          'The operation could not be completed. Please retry or contact your administrator.',
      },
    },
    { status, headers: { 'Cache-Control': 'no-store' } }
  );
}
export function sameOrigin(request: Request, maxBytes = 16384) {
  const origin = request.headers.get('origin');
  const allowed = [new URL(request.url).origin, process.env.NEXT_PUBLIC_APP_URL].filter(Boolean);
  if (!origin || !allowed.includes(origin))
    throw new Error('FORBIDDEN: A same-origin browser request is required.');
  const len = Number(request.headers.get('content-length') ?? 0);
  if (len > maxBytes) throw new Error('INVALID_INPUT: Request body is too large.');
}
export async function jsonBody(request: Request) {
  const raw = await request.text();
  if (raw.length > 16384) throw new Error('INVALID_INPUT: Request body is too large.');
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new Error('INVALID_INPUT: A JSON request body is required.');
  }
}
