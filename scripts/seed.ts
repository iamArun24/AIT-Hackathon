/** DEVELOPMENT ONLY. Creates fictional Auth users and exercises the real RPC workflow. */
import { config } from 'dotenv';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { defaultOutpassWindow, zonedParts, zonedToIso } from '../lib/domain';
config({ path: '.env.local', quiet: true });
if (process.env.NODE_ENV === 'production' || process.env.ALLOW_DEMO_SEED !== 'true')
  throw new Error(
    'Development seed requires ALLOW_DEMO_SEED=true and is prohibited in production.'
  );
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const password = process.env.DEMO_PASSWORD;
if (!url || !key || !serviceKey || !password || password.length < 12)
  throw new Error(
    'Set Supabase URL, publishable key, service-role key and your own DEMO_PASSWORD (12+ characters) in .env.local.'
  );
const admin = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
function checked<R extends { data: unknown; error: { message: string } | null }>(
  result: R
): NonNullable<R['data']> {
  if (result.error) throw new Error(result.error.message);
  return result.data as NonNullable<R['data']>;
}
async function reference(table: string, name: string) {
  return checked(
    await admin.from(table).upsert({ name }, { onConflict: 'name' }).select('id').single()
  ).id as string;
}
const department = await reference('departments', 'Demo · Computer Engineering');
const hostel = await reference('hostels', 'Demo · Maple Residence');
const gate = await reference('campus_gates', 'Demo · North Gate');
const category = await reference('leave_categories', 'Demo · Personal work');
for (const name of [
  'Demo · Home visit',
  'Demo · Medical',
  'Demo · Family function',
  'Demo · Emergency',
])
  await reference('leave_categories', name);
const room = checked(
  await admin
    .from('rooms')
    .upsert({ hostel_id: hostel, name: 'D-204' }, { onConflict: 'hostel_id,name' })
    .select('id')
    .single()
).id as string;
const accounts = [
  { alias: 'aarav', name: 'Aarav Shah', role: 'STUDENT', state: 'faculty' },
  { alias: 'isha', name: 'Isha Rao', role: 'STUDENT', state: 'day' },
  { alias: 'neha', name: 'Neha Kapoor', role: 'STUDENT', state: 'warden' },
  { alias: 'rohan', name: 'Rohan Iyer', role: 'STUDENT', state: 'approved' },
  { alias: 'meera', name: 'Meera Nair', role: 'STUDENT', state: 'outside' },
  { alias: 'dev', name: 'Dev Joshi', role: 'STUDENT', state: 'returned' },
  { alias: 'anaya', name: 'Anaya Sen', role: 'STUDENT', state: 'overdue' },
  { alias: 'kabir', name: 'Kabir Das', role: 'STUDENT', state: 'rejected' },
  { alias: 'zoya', name: 'Zoya Khan', role: 'STUDENT', state: 'emergency' },
  { alias: 'vihaan', name: 'Vihaan Patel', role: 'STUDENT', state: 'extension' },
  { alias: 'faculty', name: 'Dr. Kavya Menon', role: 'FACULTY', state: '' },
  { alias: 'warden', name: 'Priya Desai', role: 'WARDEN', state: '' },
  { alias: 'guard', name: 'Arun Kumar', role: 'GUARD', state: '' },
  { alias: 'admin', name: 'Samira Bose', role: 'ADMIN', state: '' },
];
const users: Record<string, string> = {};
const clients: Record<string, SupabaseClient> = {};
let page = 1;
const existing = new Map<string, string>();
while (true) {
  const batch = checked(await admin.auth.admin.listUsers({ page, perPage: 100 }));
  for (const user of batch.users) if (user.email) existing.set(user.email, user.id);
  if (batch.users.length < 100) break;
  page++;
}
for (const [index, account] of accounts.entries()) {
  const email = `${account.alias}@demo.campusflow.test`;
  let id = existing.get(email);
  if (!id) {
    const created = checked(
      await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { demo_only: true },
      })
    );
    id = created.user!.id;
  } else {
    checked(await admin.auth.admin.updateUserById(id, { password }));
  }
  users[account.alias] = id;
  const hosteller = account.role === 'STUDENT' && account.state !== 'day';
  checked(
    await admin.from('profiles').upsert({
      id,
      full_name: account.name,
      email,
      roll_number:
        account.role === 'STUDENT' ? `DEMO26CS${String(index + 1).padStart(3, '0')}` : null,
      department_id: department,
      residency_type: hosteller ? 'HOSTELLER' : 'DAY_SCHOLAR',
      hostel_id: hosteller ? hostel : null,
      room_id: hosteller ? room : null,
      year: account.role === 'STUDENT' ? 3 : null,
      section: account.role === 'STUDENT' ? 'A' : null,
    })
  );
  checked(
    await admin.from('user_roles').upsert(
      {
        user_id: id,
        role: account.role,
        scope_type:
          account.role === 'WARDEN' ? 'HOSTEL' : account.role === 'GUARD' ? 'GATE' : 'INSTITUTION',
        scope_id: account.role === 'WARDEN' ? hostel : account.role === 'GUARD' ? gate : null,
        active: true,
      },
      { onConflict: 'user_id,role,scope_type,scope_id' }
    )
  );
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  checked(await client.auth.signInWithPassword({ email, password }));
  clients[account.alias] = client;
  console.log(`Provisioned ${account.role}: ${email}`);
}
const oldAssignments = checked(
  await admin
    .from('approver_assignments')
    .select('id')
    .in('approver_id', [users.faculty, users.warden])
);
if (!oldAssignments.length) {
  checked(
    await admin.from('approver_assignments').insert([
      { approver_id: users.faculty, role: 'FACULTY', department_id: department },
      { approver_id: users.warden, role: 'WARDEN', hostel_id: hostel },
    ])
  );
}
for (const policy of [
  {
    name: 'Demo · Hostel academic',
    conditions: {
      leave_type: 'ACADEMIC_OUTPASS',
      residency_type: 'HOSTELLER',
      department_id: department,
    },
    stages: [
      { stage: 1, role: 'FACULTY' },
      { stage: 2, role: 'WARDEN' },
    ],
    priority: 100,
  },
  {
    name: 'Demo · Day academic',
    conditions: {
      leave_type: 'ACADEMIC_OUTPASS',
      residency_type: 'DAY_SCHOLAR',
      department_id: department,
    },
    stages: [{ stage: 1, role: 'FACULTY' }],
    priority: 100,
  },
  {
    name: 'Demo · Hostel leave',
    conditions: { leave_type: 'HOSTEL_LEAVE', residency_type: 'HOSTELLER', hostel_id: hostel },
    stages: [{ stage: 1, role: 'WARDEN' }],
    priority: 100,
  },
  {
    name: 'Demo · Emergency hostel',
    conditions: {
      leave_type: 'ACADEMIC_OUTPASS',
      residency_type: 'HOSTELLER',
      department_id: department,
      emergency: true,
    },
    stages: [{ stage: 1, role: 'WARDEN' }],
    priority: 10,
  },
]) {
  const existing = checked(
    await admin.from('workflow_policies').select('id').eq('name', policy.name)
  );
  if (!existing.length)
    checked(await clients.admin.rpc('admin_policy', { payload: { ...policy, active: true } }));
}
for (const account of accounts.filter((a) => a.role === 'STUDENT')) {
  const client = clients[account.alias];
  const prior = checked(
    await admin.from('leave_requests').select('id').eq('student_id', users[account.alias]).limit(1)
  );
  if (prior.length) {
    console.log(`Kept existing demo requests for ${account.alias}.`);
    continue;
  }
  const nowParts = zonedParts(Date.now(), 'Asia/Kolkata');
  const sixHoursParts = zonedParts(Date.now() + 6 * 3600000, 'Asia/Kolkata');
  const insideOutpassWindow =
    nowParts.date === sixHoursParts.date &&
    nowParts.time >= '07:00' &&
    sixHoursParts.time <= '22:00';
  const isHosteller = account.role === 'STUDENT' && account.state !== 'day';
  const useHostelLeave = !insideOutpassWindow && isHosteller && !['faculty', 'day', 'emergency'].includes(account.state);
  const outpassWin = defaultOutpassWindow(Date.now(), 'Asia/Kolkata', '07:00', '22:00');
  const request = checked(
    await client.rpc('submit_request', {
      payload: {
        leave_type: useHostelLeave ? 'HOSTEL_LEAVE' : 'ACADEMIC_OUTPASS',
        category_id: category,
        reason: `DEMO ONLY · ${account.name} has a fictional appointment in the city.`,
        destination: 'Demo · City centre',
        starts_at:
          useHostelLeave || insideOutpassWindow
            ? new Date(Date.now() - 60000).toISOString()
            : zonedToIso(outpassWin.date, outpassWin.startTime, 'Asia/Kolkata'),
        expected_return_at:
          useHostelLeave || insideOutpassWindow
            ? new Date(Date.now() + 6 * 3600000).toISOString()
            : zonedToIso(outpassWin.date, outpassWin.endTime, 'Asia/Kolkata'),
        emergency_contact: '+91 00000 00000',
        emergency: account.state === 'emergency',
        idempotency_key: crypto.randomUUID(),
      },
    })
  ) as string;
  if (['faculty', 'day', 'emergency'].includes(account.state)) continue;
  let steps = checked(
    await admin.from('approval_steps').select('*').eq('request_id', request).order('stage_number')
  );
  if (steps.length > 1) {
    checked(
      await clients.faculty.rpc('decide_approval', {
        step: steps[0].id,
        decision: 'APPROVED',
        remarks: 'Demo · Academic context reviewed.',
      })
    );
    if (account.state === 'warden') continue;
    steps = checked(
      await admin.from('approval_steps').select('*').eq('request_id', request).order('stage_number')
    );
    checked(
      await clients.warden.rpc('decide_approval', {
        step: steps[1].id,
        decision: account.state === 'rejected' ? 'REJECTED' : 'APPROVED',
        remarks:
          account.state === 'rejected'
            ? 'Demo · Requested timing conflicts with a residence obligation.'
            : 'Demo · Residence permission granted.',
      })
    );
  } else {
    checked(
      await clients.warden.rpc('decide_approval', {
        step: steps[0].id,
        decision: account.state === 'rejected' ? 'REJECTED' : 'APPROVED',
        remarks:
          account.state === 'rejected'
            ? 'Demo · Requested timing conflicts with a residence obligation.'
            : 'Demo · Residence permission granted.',
      })
    );
  }
  if (['approved', 'rejected'].includes(account.state)) continue;
  const pass = checked(
    await admin.from('gate_passes').select('id').eq('request_id', request).single()
  ).id;
  const issue = async () => checked(await client.rpc('issue_qr', { pass })).token as string;
  let result = checked(
    await clients.guard.rpc('guard_confirm_limited', {
      credential: await issue(),
      gate,
      direction: 'EXIT',
      command: crypto.randomUUID(),
    })
  );
  if (result.error) throw new Error(result.error);
  if (account.state === 'returned') {
    result = checked(
      await clients.guard.rpc('guard_confirm_limited', {
        credential: await issue(),
        gate,
        direction: 'RETURN',
        command: crypto.randomUUID(),
      })
    );
    if (result.error) throw new Error(result.error);
  }
  if (account.state === 'extension')
    checked(
      await client.rpc('request_extension', {
        request,
        return_at: new Date(Date.now() + 8 * 3600000).toISOString(),
        reason_text: 'DEMO ONLY · Appointment is taking longer than expected.',
      })
    );
  if (account.state === 'overdue') {
    // Explicitly labeled historical demo fixture, not a production clock override.
    const start = new Date(Date.now() - 4 * 3600000).toISOString(),
      end = new Date(Date.now() - 3600000).toISOString();
    checked(
      await admin
        .from('leave_requests')
        .update({ starts_at: start, expected_return_at: end })
        .eq('id', request)
    );
    checked(
      await admin.from('gate_passes').update({ valid_from: start, valid_until: end }).eq('id', pass)
    );
    checked(
      await admin.from('audit_logs').insert({
        actor_id: users.admin,
        action: 'DEMO_HISTORICAL_FIXTURE',
        entity_type: 'PASS',
        entity_id: pass,
        explanation:
          'Development-only historical deadline fixture for overdue demonstration. Exit was confirmed through the guard RPC.',
      })
    );
  }
}
console.log(
  'Demo provisioning complete. Passwords are never printed. Sign in with the DEMO_PASSWORD you supplied. Never run this seed against production.'
);
