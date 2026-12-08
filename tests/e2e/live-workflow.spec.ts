import { test, expect, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
const enabled = process.env.RUN_LIVE_E2E === 'true';
const password = process.env.DEMO_PASSWORD ?? '';
/** The server renders interactive-looking markup first; wait for React to take over. */
async function hydrated(page: Page) {
  await page.waitForLoadState('networkidle');
}
async function login(page: Page, email: string) {
  await page.goto('/login');
  await hydrated(page);
  await page.getByLabel('College email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in to CampusFlow' }).click();
  await expect(page.getByRole('heading', { name: /welcome back/ })).toBeVisible();
  await hydrated(page);
}
test.describe('live Supabase vertical slice', () => {
  test.setTimeout(180000);
  test.skip(
    !enabled,
    'Requires a migrated/seeded development Supabase project and RUN_LIVE_E2E=true.'
  );
  test('student → faculty → warden → pass → guard exit → fresh QR → return', async ({
    browser,
    baseURL,
  }) => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL!,
      key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      service = process.env.SUPABASE_SERVICE_ROLE_KEY!;
    expect(Boolean(url && key && service && password.length >= 12)).toBe(true);
    const admin = createClient(url, service, { auth: { persistSession: false } });
    const { data: faculty } = await admin
      .from('profiles')
      .select('id,department_id')
      .eq('email', 'faculty@demo.campusflow.test')
      .single();
    const { data: warden } = await admin
      .from('profiles')
      .select('id')
      .eq('email', 'warden@demo.campusflow.test')
      .single();
    expect(faculty).toBeTruthy();
    expect(warden).toBeTruthy();
    const { data: assignment } = await admin
      .from('approver_assignments')
      .select('hostel_id')
      .eq('approver_id', warden!.id)
      .not('hostel_id', 'is', null)
      .eq('active', true)
      .single();
    expect(assignment).toBeTruthy();
    const stamp = Date.now();
    // Unique per run: leftovers from an interrupted run must not match this run's rows.
    const name = `E2E Demo Student ${stamp}`;
    const email = `e2e-${stamp}@demo.campusflow.test`;
    const { data: user, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { demo_only: true },
    });
    expect(error).toBeNull();
    const id = user.user!.id;
    const insert = await admin.from('profiles').insert({
      id,
      email,
      full_name: name,
      roll_number: `E2E${stamp}`,
      residency_type: 'HOSTELLER',
      department_id: faculty!.department_id,
      hostel_id: assignment!.hostel_id,
    });
    expect(insert.error).toBeNull();
    expect(
      (
        await admin
          .from('user_roles')
          .insert({ user_id: id, role: 'STUDENT', scope_type: 'INSTITUTION' })
      ).error
    ).toBeNull();
    const contexts = await Promise.all(
      Array.from({ length: 4 }, () => browser.newContext({ baseURL }))
    );
    const [student, facultyPage, wardenPage, guard] = await Promise.all(
      contexts.map((c) => c.newPage())
    );
    try {
      await login(student, email);
      await student.getByRole('button', { name: 'Academic outpass', exact: true }).click();
      await student.getByLabel('Leave category').selectOption({ label: 'Demo · Personal work' });
      await student.getByLabel('Destination', { exact: true }).fill('E2E demo destination');
      await student
        .getByLabel('Reason for your request')
        .fill('E2E DEMO ONLY · verifying a real persisted workflow.');
      const now = new Date();
      const ist = (ms: number) => {
        const parts = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Kolkata',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23',
        }).formatToParts(new Date(ms));
        const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
        return {
          date: `${get('year')}-${get('month')}-${get('day')}`,
          hh: Number(get('hour')),
          mm: Number(get('minute')),
        };
      };
      const cur = ist(now.getTime());
      const inWindow = cur.hh >= 7 && cur.hh < 21;
      const targetDate = inWindow ? cur.date : ist(now.getTime() + 86400000).date;
      await student.getByLabel('Outpass date (Asia/Kolkata)', { exact: true }).fill(targetDate);
      await student
        .getByLabel('Departure time (07:00–22:00)', { exact: true })
        .fill(
          inWindow
            ? `${String(cur.hh).padStart(2, '0')}:${String(cur.mm).padStart(2, '0')}`
            : '09:00'
        );
      await student
        .getByLabel('Expected return (07:00–22:00)', { exact: true })
        .fill(
          inWindow
            ? `${String(cur.hh + 1).padStart(2, '0')}:${String(cur.mm).padStart(2, '0')}`
            : '11:00'
        );
      await student.getByRole('button', { name: 'Submit request', exact: true }).click();
      await expect(
        student.getByText('Request submitted. Your approval journey has started.')
      ).toBeVisible();
      const { data: requests } = await admin
        .from('leave_requests')
        .select('id,reference')
        .eq('student_id', id)
        .single();
      expect(requests).toBeTruthy();
      const requestId = requests!.id;
      await login(facultyPage, 'faculty@demo.campusflow.test');
      await facultyPage.getByRole('button', { name: 'Pending approvals', exact: false }).click();
      await facultyPage.getByLabel('Search applications', { exact: true }).fill(name);
      await facultyPage
        .getByRole('row')
        .filter({ hasText: name })
        .getByRole('button', { name: 'Academic Outpass', exact: true })
        .click();
      await facultyPage.getByRole('button', { name: 'Approve request', exact: true }).click();
      await facultyPage.getByRole('button', { name: 'Confirm approval', exact: true }).click();
      await expect(facultyPage.getByText('Your action has been recorded.')).toBeVisible();
      expect(
        (await admin.from('gate_passes').select('id').eq('request_id', requestId)).data
      ).toEqual([]);
      await login(wardenPage, 'warden@demo.campusflow.test');
      await wardenPage.getByRole('button', { name: 'Pending approvals', exact: false }).click();
      await wardenPage.getByLabel('Search applications', { exact: true }).fill(name);
      await wardenPage
        .getByRole('row')
        .filter({ hasText: name })
        .getByRole('button', { name: 'Academic Outpass', exact: true })
        .click();
      await wardenPage.getByRole('button', { name: 'Approve request', exact: true }).click();
      await wardenPage.getByRole('button', { name: 'Confirm approval', exact: true }).click();
      await expect(wardenPage.getByText('Your action has been recorded.')).toBeVisible();
      await student.reload();
      await student.getByRole('button', { name: 'Digital gatepasses', exact: true }).click();
      await expect(student.getByRole('button', { name: 'Generate secure QR' })).toBeVisible();
      await student.getByRole('button', { name: 'Generate secure QR' }).click();
      await expect(student.locator('.qr-area svg')).toBeVisible();
      const studentApi = createClient(url, key, { auth: { persistSession: false } });
      expect((await studentApi.auth.signInWithPassword({ email, password })).error).toBeNull();
      const { data: pass } = await admin
        .from('gate_passes')
        .select('id')
        .eq('request_id', requestId)
        .single();
      expect(pass).toBeTruthy();
      if (!inWindow) {
        await admin
          .from('gate_passes')
          .update({
            valid_from: new Date(Date.now() - 60000).toISOString(),
            valid_until: new Date(Date.now() + 3600000).toISOString(),
          })
          .eq('id', pass!.id);
      }
      const issue = async () => {
        const r = await studentApi.rpc('issue_qr', { pass: pass!.id });
        expect(r.error).toBeNull();
        return r.data.token as string;
      };
      let token = await issue();
      await guard.goto('/login');
      await guard.getByLabel('College email').fill('guard@demo.campusflow.test');
      await guard.getByLabel('Password', { exact: true }).fill(password);
      await guard.getByRole('button', { name: 'Sign in to CampusFlow' }).click();
      await expect(guard.getByRole('heading', { name: 'Gate verification' })).toBeVisible();
      await guard.getByLabel('Secure QR credential').fill(token);
      await guard.getByRole('button', { name: 'Verify pass', exact: true }).click();
      await expect(guard.getByText('Credential verified by server')).toBeVisible();
      await guard.getByText('I have checked the student’s campus ID and identity.').click();
      await guard.getByRole('button', { name: 'Confirm exit', exact: true }).click();
      await expect(guard.getByRole('heading', { name: 'Exit recorded' })).toBeVisible();
      await wardenPage.reload();
      await wardenPage.getByRole('button', { name: 'Students outside', exact: false }).click();
      await expect(wardenPage.getByText(name, { exact: true })).toBeVisible();
      await guard.getByRole('button', { name: 'Verify pass', exact: true }).click();
      await expect(
        guard.getByRole('alert').filter({ hasText: 'expired or already consumed' })
      ).toBeVisible();
      token = await issue();
      await guard.getByLabel('Secure QR credential').fill(token);
      await guard.getByRole('button', { name: 'Verify pass', exact: true }).click();
      await guard.getByText('I have checked the student’s campus ID and identity.').click();
      await guard.getByRole('button', { name: 'Confirm return', exact: true }).click();
      await expect(guard.getByRole('heading', { name: 'Welcome back', exact: true })).toBeVisible();
      expect(
        (await admin.from('gate_passes').select('movement').eq('id', pass!.id).single()).data
          ?.movement
      ).toBe('RETURNED');
    } finally {
      await Promise.all(contexts.map((c) => c.close()));
      await admin.from('profiles').update({ account_status: 'DISABLED' }).eq('id', id);
    }
  });
});
