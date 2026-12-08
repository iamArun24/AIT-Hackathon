import { test, expect, type BrowserContext, type Browser } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
const enabled = process.env.RUN_LIVE_E2E === 'true';
const password = process.env.DEMO_PASSWORD ?? '';
test.describe('live security and late return scenarios', () => {
  test.skip(
    !enabled,
    'Requires an explicitly enabled migrated/seeded development Supabase project.'
  );
  let admin: SupabaseClient;
  let browser: Browser;
  let origin: string;
  let department: string;
  let hostel: string;
  let category: string;
  let gate: string;
  const created: string[] = [];
  const contexts: BrowserContext[] = [];
  test.beforeAll(async ({ browser: instance, baseURL }) => {
    browser = instance;
    origin = new URL(baseURL!).origin;
    expect(password.length).toBeGreaterThanOrEqual(12);
    admin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { persistSession: false } }
    );
    const faculty = await admin
      .from('profiles')
      .select('department_id')
      .eq('email', 'faculty@demo.campusflow.test')
      .single();
    expect(faculty.error).toBeNull();
    department = faculty.data!.department_id;
    const h = await admin
      .from('hostels')
      .select('id')
      .eq('name', 'Demo · Maple Residence')
      .single();
    hostel = h.data!.id;
    const c = await admin
      .from('leave_categories')
      .select('id')
      .eq('name', 'Demo · Personal work')
      .single();
    category = c.data!.id;
    const g = await admin
      .from('campus_gates')
      .select('id')
      .eq('name', 'Demo · North Gate')
      .single();
    gate = g.data!.id;
  });
  test.afterAll(async () => {
    await Promise.all(contexts.map((c) => c.close()));
    if (admin && created.length)
      await admin.from('profiles').update({ account_status: 'DISABLED' }).in('id', created);
  });
  async function session(email: string) {
    const context = await browser.newContext({ baseURL: origin });
    contexts.push(context);
    const response = await context.request.post('/api/auth/login', {
      data: { email, password },
      headers: { Origin: origin },
    });
    expect(response.status()).toBe(200);
    return context;
  }
  async function post(context: BrowserContext, path: string, body: unknown) {
    return context.request.post(`/api/${path}`, { data: body, headers: { Origin: origin } });
  }
  async function student() {
    const email = `e2e-sec-${crypto.randomUUID()}@demo.campusflow.test`;
    const result = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { demo_only: true },
    });
    expect(result.error).toBeNull();
    const id = result.data.user!.id;
    created.push(id);
    expect(
      (
        await admin.from('profiles').insert({
          id,
          email,
          full_name: 'E2E Security Student',
          residency_type: 'HOSTELLER',
          department_id: department,
          hostel_id: hostel,
        })
      ).error
    ).toBeNull();
    expect(
      (
        await admin
          .from('user_roles')
          .insert({ user_id: id, role: 'STUDENT', scope_type: 'INSTITUTION' })
      ).error
    ).toBeNull();
    const context = await session(email);
    const istDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(
      new Date(Date.now() + 86400000)
    );
    const payload = {
      leave_type: 'ACADEMIC_OUTPASS',
      category_id: category,
      reason: 'E2E DEMO ONLY · real server policy validation.',
      destination: 'E2E destination',
      starts_at: `${istDate}T09:00:00+05:30`,
      expected_return_at: `${istDate}T11:00:00+05:30`,
      emergency: false,
      idempotency_key: crypto.randomUUID(),
    };
    const response = await post(context, 'requests', payload);
    expect(response.status()).toBe(200);
    const request = (await response.json()).data as string;
    return { context, request, payload, id, email, istDate };
  }
  async function decide(request: string, reject = false) {
    const faculty = await session('faculty@demo.campusflow.test'),
      warden = await session('warden@demo.campusflow.test');
    const steps = await admin
      .from('approval_steps')
      .select('id,stage_number')
      .eq('request_id', request)
      .order('stage_number');
    expect(steps.data).toHaveLength(2);
    expect(
      (
        await post(faculty, `approvals/${steps.data![0].id}/decision`, {
          decision: 'APPROVED',
          remarks: 'E2E review',
        })
      ).status()
    ).toBe(200);
    expect(
      (
        await post(warden, `approvals/${steps.data![1].id}/decision`, {
          decision: reject ? 'REJECTED' : 'APPROVED',
          remarks: reject ? 'E2E rejection reason' : 'E2E review',
        })
      ).status()
    ).toBe(200);
    const pass = await admin
      .from('gate_passes')
      .select('id')
      .eq('request_id', request)
      .maybeSingle();
    return pass.data?.id as string | undefined;
  }
  test('overlapping student submission shows policy feedback in the browser', async () => {
    const s = await student();
    const page = await s.context.newPage();
    await page.goto('/student');
    await page.getByRole('button', { name: 'Academic outpass', exact: true }).click();
    await page.getByLabel('Leave category').selectOption(category);
    await page.getByLabel('Destination', { exact: true }).fill('Overlapping appointment');
    await page
      .getByLabel('Reason for your request')
      .fill('E2E DEMO ONLY · this intentionally overlaps.');
    await page.getByLabel('Outpass date (Asia/Kolkata)', { exact: true }).fill(s.istDate);
    await page.getByLabel('Departure time (07:00–22:00)', { exact: true }).fill('09:00');
    await page.getByLabel('Expected return (07:00–22:00)', { exact: true }).fill('11:00');
    await page.getByRole('button', { name: 'Submit request', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'overlaps' })).toBeVisible();
  });
  test('unassigned faculty cannot read or decide another student request', async () => {
    const s = await student();
    const email = `e2e-faculty-${crypto.randomUUID()}@demo.campusflow.test`;
    const result = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    expect(result.error).toBeNull();
    const id = result.data.user!.id;
    created.push(id);
    expect(
      (await admin.from('profiles').insert({ id, email, full_name: 'E2E Unassigned Faculty' }))
        .error
    ).toBeNull();
    expect(
      (
        await admin
          .from('user_roles')
          .insert({ user_id: id, role: 'FACULTY', scope_type: 'INSTITUTION' })
      ).error
    ).toBeNull();
    const context = await session(email);
    const step = await admin
      .from('approval_steps')
      .select('id')
      .eq('request_id', s.request)
      .eq('stage_number', 1)
      .single();
    const response = await post(context, `approvals/${step.data!.id}/decision`, {
      decision: 'APPROVED',
      remarks: 'Unauthorized attempt',
    });
    expect(response.status()).toBe(403);
    expect((await context.request.get(`/api/requests/${s.request}`)).status()).toBe(404);
  });
  test('second-stage rejection cannot issue a usable pass', async () => {
    const s = await student();
    expect(await decide(s.request, true)).toBeUndefined();
    const response = await post(s.context, `passes/${crypto.randomUUID()}/qr-token`, {});
    expect(response.status()).toBe(403);
    const r = await admin.from('leave_requests').select('status').eq('id', s.request).single();
    expect(r.data!.status).toBe('REJECTED');
  });
  test('expired QR credentials are rejected by the authenticated guard API', async () => {
    const s = await student(),
      pass = await decide(s.request);
    const qr = await post(s.context, `passes/${pass}/qr-token`, {});
    const token = (await qr.json()).data.token;
    expect(
      (
        await admin
          .from('gate_qr_tokens')
          .update({ expires_at: new Date(Date.now() - 1000).toISOString() })
          .eq('pass_id', pass!)
      ).error
    ).toBeNull();
    const guard = await session('guard@demo.campusflow.test');
    const response = await post(guard, 'gate/verify', { token });
    expect(response.status()).toBe(409);
    expect((await response.json()).error.code).toBe('INVALID_TOKEN');
  });
  test('a late outside student can return; reused credential cannot replay', async () => {
    const s = await student(),
      pass = await decide(s.request),
      guard = await session('guard@demo.campusflow.test');
    expect(
      (
        await admin
          .from('gate_passes')
          .update({
            valid_from: new Date(Date.now() - 60000).toISOString(),
            valid_until: new Date(Date.now() + 3600000).toISOString(),
          })
          .eq('id', pass!)
      ).error
    ).toBeNull();
    const mint = async () => {
      const response = await post(s.context, `passes/${pass}/qr-token`, {});
      expect(response.status()).toBe(200);
      return (await response.json()).data.token as string;
    };
    let token = await mint();
    expect(
      (
        await post(guard, 'gate/confirm', {
          token,
          gate_id: gate,
          direction: 'EXIT',
          command_id: crypto.randomUUID(),
        })
      ).status()
    ).toBe(200);
    const start = new Date(Date.now() - 7200000).toISOString(),
      end = new Date(Date.now() - 3600000).toISOString();
    expect(
      (
        await admin
          .from('gate_passes')
          .update({ valid_from: start, valid_until: end })
          .eq('id', pass!)
      ).error
    ).toBeNull();
    expect(
      (
        await admin
          .from('leave_requests')
          .update({ starts_at: start, expected_return_at: end })
          .eq('id', s.request)
      ).error
    ).toBeNull();
    await admin.from('audit_logs').insert({
      action: 'E2E_HISTORICAL_FIXTURE',
      entity_type: 'PASS',
      entity_id: pass,
      explanation: 'Explicit development-only late-return fixture.',
    });
    token = await mint();
    const verified = await post(guard, 'gate/verify', { token });
    expect((await verified.json()).data.late).toBe(true);
    const response = await post(guard, 'gate/confirm', {
      token,
      gate_id: gate,
      direction: 'RETURN',
      command_id: crypto.randomUUID(),
    });
    expect(response.status()).toBe(200);
    expect((await response.json()).data.late).toBe(true);
    const replay = await post(guard, 'gate/confirm', {
      token,
      gate_id: gate,
      direction: 'RETURN',
      command_id: crypto.randomUUID(),
    });
    expect(replay.status()).toBe(409);
    expect(
      (await admin.from('gate_passes').select('movement').eq('id', pass!).single()).data!.movement
    ).toBe('RETURNED');
  });
});
