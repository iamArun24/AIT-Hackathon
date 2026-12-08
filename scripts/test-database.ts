import { PGlite } from '@electric-sql/pglite';
import { readFile, readdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { zonedParts, zonedToIso } from '../lib/domain';
const db = new PGlite();
let checks = 0;
async function test(name: string, run: () => Promise<void>) {
  await run();
  checks++;
  console.log(`PASS ${name}`);
}
async function actor(id: string | null) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id ?? '']);
  await db.exec('set role authenticated');
}
async function root() {
  await db.exec('reset role');
}
async function rpc<T = unknown>(name: string, args: unknown[] = []): Promise<T> {
  const call = name === 'confirm_gate' ? 'guard_confirm_limited' : name;
  const r = await db.query<{ result: T }>(
    `select public.${call}(${args.map((_, i) => '$' + (i + 1)).join(',')}) as result`,
    args
  );
  const value = r.rows[0].result;
  if (name === 'confirm_gate' && value && typeof value === 'object' && 'error' in value)
    throw new Error(String(value.error));
  return value;
}
const ms = (value: unknown) => new Date(value as string).getTime();
async function rejected(run: () => Promise<unknown>, match: RegExp) {
  await assert.rejects(run, match);
}
try {
  await db.exec(
    "create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$; grant usage on schema auth to authenticated,anon,service_role; grant execute on function auth.uid() to authenticated,anon,service_role;"
  );
  for (const file of (await readdir('supabase/migrations'))
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    await db.exec(await readFile(`supabase/migrations/${file}`, 'utf8'));
    console.log(`APPLIED ${file}`);
  }
  const ids = Object.fromEntries(
    [
      'student',
      'day',
      'faculty',
      'stranger',
      'warden',
      'otherWarden',
      'guard',
      'admin',
      'hostel',
      'otherHostel',
      'department',
      'gate',
      'category',
    ].map((n) => [n, crypto.randomUUID()])
  );
  await db.query('insert into departments(id,name) values($1,$2)', [
    ids.department,
    'Test Engineering',
  ]);
  await db.query('insert into hostels(id,name) values($1,$2),($3,$4)', [
    ids.hostel,
    'Test Residence',
    ids.otherHostel,
    'Unrelated Residence',
  ]);
  await db.query('insert into campus_gates(id,name) values($1,$2)', [ids.gate, 'Test Gate']);
  await db.query('insert into leave_categories(id,name) values($1,$2)', [ids.category, 'Personal']);
  for (const key of [
    'student',
    'day',
    'faculty',
    'stranger',
    'warden',
    'otherWarden',
    'guard',
    'admin',
  ]) {
    await db.query('insert into auth.users(id) values($1)', [ids[key]]);
    await db.query(
      'insert into profiles(id,full_name,email,roll_number,department_id,residency_type,hostel_id) values($1,$2,$3,$4,$5,$6,$7)',
      [
        ids[key],
        `Test ${key}`,
        `${key}@example.test`,
        key === 'student' ? 'TEST001' : key === 'day' ? 'TEST002' : null,
        ids.department,
        key === 'student' ? 'HOSTELLER' : 'DAY_SCHOLAR',
        key === 'student' ? ids.hostel : null,
      ]
    );
    const role = (
      {
        student: 'STUDENT',
        day: 'STUDENT',
        faculty: 'FACULTY',
        stranger: 'FACULTY',
        warden: 'WARDEN',
        otherWarden: 'WARDEN',
        guard: 'GUARD',
        admin: 'ADMIN',
      } as Record<string, string>
    )[key];
    const scope =
      key === 'warden' || key === 'otherWarden'
        ? 'HOSTEL'
        : key === 'guard'
          ? 'GATE'
          : 'INSTITUTION';
    await db.query('insert into user_roles(user_id,role,scope_type,scope_id) values($1,$2,$3,$4)', [
      ids[key],
      role,
      scope,
      key === 'warden'
        ? ids.hostel
        : key === 'otherWarden'
          ? ids.otherHostel
          : key === 'guard'
            ? ids.gate
            : null,
    ]);
  }
  await db.query(
    "insert into approver_assignments(approver_id,role,department_id) values($1,'FACULTY',$2)",
    [ids.faculty, ids.department]
  );
  await db.query(
    "insert into approver_assignments(approver_id,role,hostel_id) values($1,'WARDEN',$2)",
    [ids.warden, ids.hostel]
  );
  await actor(ids.admin);
  const pol = await rpc<string>('admin_policy', [
    JSON.stringify({
      name: 'Hosteller academic',
      priority: 100,
      conditions: { leave_type: 'ACADEMIC_OUTPASS', residency_type: 'HOSTELLER' },
      stages: [
        { stage: 1, role: 'FACULTY' },
        { stage: 2, role: 'WARDEN' },
      ],
      active: true,
    }),
  ]);
  await rpc('admin_policy', [
    JSON.stringify({
      name: 'Day academic',
      priority: 100,
      conditions: { leave_type: 'ACADEMIC_OUTPASS', residency_type: 'DAY_SCHOLAR' },
      stages: [{ stage: 1, role: 'FACULTY' }],
      active: true,
    }),
  ]);
  const slot = (daysOffset = 0, start = '09:00', end = '11:00') => {
    const date = zonedParts(Date.now() + (daysOffset + 1) * 86400000, 'Asia/Kolkata').date;
    return {
      starts_at: zonedToIso(date, start, 'Asia/Kolkata'),
      expected_return_at: zonedToIso(date, end, 'Asia/Kolkata'),
    };
  };
  const base = (offset = 0) => ({
    leave_type: 'ACADEMIC_OUTPASS',
    category_id: ids.category,
    reason: 'Test appointment for database verification.',
    destination: 'Test destination',
    ...slot(offset),
    idempotency_key: crypto.randomUUID(),
  });
  let request = '';
  let steps: { id: string; stage_number: number }[] = [];
  let pass = '';
  let token = '';
  let exitCommand = '';
  await test('student submission persists policy and sequential stages', async () => {
    await actor(ids.student);
    request = await rpc('submit_request', [JSON.stringify(base())]);
    const r = await db.query<{ status: string; policy_id: string }>(
      'select status,policy_id from leave_requests where id=$1',
      [request]
    );
    assert.equal(r.rows[0].status, 'PENDING');
    assert.equal(r.rows[0].policy_id, pol);
    steps = (
      await db.query<{ id: string; stage_number: number }>(
        'select id,stage_number from approval_steps where request_id=$1 order by stage_number',
        [request]
      )
    ).rows;
    assert.equal(steps.length, 2);
  });
  await test('duplicate submission is idempotent and mismatched retry rejected', async () => {
    await actor(ids.day);
    const input = base(1);
    const a = await rpc('submit_request', [JSON.stringify(input)]);
    assert.equal(await rpc('submit_request', [JSON.stringify(input)]), a);
    await rejected(
      () =>
        rpc('submit_request', [JSON.stringify({ ...input, destination: 'Changed destination' })]),
      /IDEMPOTENCY_CONFLICT/
    );
  });
  await test('student isolation and privileged role protection', async () => {
    await actor(ids.day);
    assert.equal(
      (await db.query('select * from leave_requests where id=$1', [request])).rows.length,
      0
    );
    await rejected(
      () => db.query("insert into user_roles(user_id,role) values($1,'ADMIN')", [ids.day]),
      /permission denied/
    );
    await rejected(() => rpc('admin_policy', [JSON.stringify({})]), /FORBIDDEN/);
  });
  await test('overlap and invalid time fail on the database', async () => {
    await actor(ids.student);
    await rejected(() => rpc('submit_request', [JSON.stringify(base())]), /OVERLAP/);
    const input = base(4);
    await rejected(
      () =>
        rpc('submit_request', [JSON.stringify({ ...input, expected_return_at: input.starts_at })]),
      /INVALID_TIME/
    );
  });
  await test('missing or inactive approver fails closed', async () => {
    await root();
    await db.query("update approver_assignments set active=false where role='WARDEN'");
    await actor(ids.student);
    await rejected(() => rpc('submit_request', [JSON.stringify(base(5))]), /MISSING_APPROVER/);
    await root();
    await db.query("update approver_assignments set active=true where role='WARDEN'");
  });
  await test('unrelated faculty cannot read or approve the request', async () => {
    await actor(ids.stranger);
    assert.equal(
      (await db.query('select * from leave_requests where id=$1', [request])).rows.length,
      0
    );
    await rejected(() => rpc('decide_approval', [steps[0].id, 'APPROVED', '']), /FORBIDDEN/);
  });
  await test('unrelated hostel warden has no access', async () => {
    await actor(ids.otherWarden);
    assert.equal(
      (await db.query('select * from leave_requests where id=$1', [request])).rows.length,
      0
    );
    await rejected(() => rpc('decide_approval', [steps[1].id, 'APPROVED', '']), /FORBIDDEN/);
  });
  await test('future mandatory stage cannot act early', async () => {
    await actor(ids.warden);
    await rejected(() => rpc('decide_approval', [steps[1].id, 'APPROVED', '']), /NOT_ACTIONABLE/);
  });
  await test('faculty approval is idempotent and does not issue a final pass', async () => {
    await actor(ids.faculty);
    await rpc('decide_approval', [steps[0].id, 'APPROVED', 'Reviewed']);
    await rpc('decide_approval', [steps[0].id, 'APPROVED', 'Reviewed']);
    assert.equal(
      (await db.query('select * from gate_passes where request_id=$1', [request])).rows.length,
      0
    );
    assert.equal(
      (await db.query('select * from approval_decisions where step_id=$1', [steps[0].id])).rows
        .length,
      1
    );
    await rejected(
      () => rpc('decide_approval', [steps[0].id, 'REJECTED', 'Changed decision']),
      /NOT_ACTIONABLE/
    );
  });
  await test('last mandatory approval atomically issues exactly one pass', async () => {
    await actor(ids.warden);
    await rpc('decide_approval', [steps[1].id, 'APPROVED', 'Reviewed']);
    await rpc('decide_approval', [steps[1].id, 'APPROVED', 'Reviewed']);
    const result = await db.query<{ id: string; movement: string }>(
      'select id,movement from gate_passes where request_id=$1',
      [request]
    );
    assert.equal(result.rows.length, 1);
    assert.equal(result.rows[0].movement, 'NOT_EXITED');
    pass = result.rows[0].id;
  });
  await test('guard cannot access reasons or token tables', async () => {
    await actor(ids.guard);
    assert.equal((await db.query('select * from leave_requests')).rows.length, 0);
    assert.equal((await db.query('select * from gate_qr_tokens')).rows.length, 0);
    await rejected(() => rpc('issue_qr', [pass]), /FORBIDDEN/);
  });
  await test('token refresh invalidates old credential and verification exposes minimal information', async () => {
    await root();
    await db.query(
      "update gate_passes set valid_from=now()-interval '10 minutes' where id=$1",
      [pass]
    );
    await actor(ids.student);
    const old = await rpc<{ token: string }>('issue_qr', [pass]);
    const fresh = await rpc<{ token: string }>('issue_qr', [pass]);
    token = fresh.token;
    await actor(ids.guard);
    const expired = await rpc<{ error: string }>('guard_verify_limited', [old.token]);
    assert.match(expired.error, /INVALID_TOKEN/);
    const verified = await rpc<Record<string, unknown>>('guard_verify_limited', [token]);
    assert.equal(verified.action, 'EXIT');
    assert.equal(verified.reason, undefined);
    assert.equal(verified.student_name, 'Test student');
  });
  await test('guard gate scope and direction are enforced', async () => {
    await actor(ids.guard);
    await rejected(
      () => rpc('confirm_gate', [token, crypto.randomUUID(), 'EXIT', crypto.randomUUID()]),
      /FORBIDDEN/
    );
    await rejected(
      () => rpc('confirm_gate', [token, ids.gate, 'RETURN', crypto.randomUUID()]),
      /INVALID_TRANSITION/
    );
  });
  await test('exit confirmation consumes credential; network retry is idempotent', async () => {
    await actor(ids.guard);
    exitCommand = crypto.randomUUID();
    const a = await rpc<{ id: string }>('confirm_gate', [token, ids.gate, 'EXIT', exitCommand]);
    const b = await rpc<{ id: string }>('confirm_gate', [token, ids.gate, 'EXIT', exitCommand]);
    assert.equal(a.id, b.id);
    await rejected(
      () => rpc('confirm_gate', [token, ids.gate, 'EXIT', crypto.randomUUID()]),
      /INVALID_TOKEN/
    );
    await actor(ids.warden);
    assert.equal(
      (await db.query("select * from gate_passes where id=$1 and movement='OUTSIDE'", [pass])).rows
        .length,
      1
    );
  });
  await test('extension runs every policy stage and updates validity only after the last', async () => {
    await actor(ids.student);
    const before = (
      await db.query<{ expected_return_at: string }>(
        'select expected_return_at from leave_requests where id=$1',
        [request]
      )
    ).rows[0].expected_return_at;
    const target = new Date(ms(before) + 7200000).toISOString();
    const extension = await rpc<string>('request_extension', [
      request,
      target,
      'Need more time for the appointment.',
    ]);
    await rejected(
      () =>
        rpc('request_extension', [
          request,
          new Date(ms(before) + 9000000).toISOString(),
          'A second overlapping extension request.',
        ]),
      /EXTENSION_PENDING/
    );
    await actor(ids.stranger);
    await rejected(() => rpc('decide_extension', [extension, 'APPROVED', '']), /FORBIDDEN/);
    await actor(ids.warden);
    await rejected(() => rpc('decide_extension', [extension, 'APPROVED', '']), /NOT_ACTIONABLE/);
    await actor(ids.faculty);
    await rpc('decide_extension', [extension, 'APPROVED', 'Academic side agrees']);
    await rpc('decide_extension', [extension, 'APPROVED', 'Academic side agrees']);
    await root();
    const mid = (
      await db.query<{ status: string; expected_return_at: string; valid_until: string }>(
        'select e.status,r.expected_return_at,p.valid_until from leave_extensions e join leave_requests r on r.id=e.request_id join gate_passes p on p.request_id=r.id where e.id=$1',
        [extension]
      )
    ).rows[0];
    assert.equal(mid.status, 'PENDING');
    assert.equal(ms(mid.expected_return_at), ms(before));
    assert.equal(ms(mid.valid_until), ms(before));
    await actor(ids.warden);
    await rpc('decide_extension', [extension, 'APPROVED', 'Reviewed extension']);
    await root();
    const after = (
      await db.query<{ status: string; expected_return_at: string; valid_until: string }>(
        'select e.status,r.expected_return_at,p.valid_until from leave_extensions e join leave_requests r on r.id=e.request_id join gate_passes p on p.request_id=r.id where e.id=$1',
        [extension]
      )
    ).rows[0];
    assert.equal(after.status, 'APPROVED');
    assert.equal(ms(after.expected_return_at), ms(target));
    assert.equal(ms(after.valid_until), ms(target));
  });
  await test('revocation preserves a physical exit and allows a late return', async () => {
    await actor(ids.admin);
    await rpc('revoke_pass', [pass, 'Operational revocation test']);
    await root();
    await db.query(
      "update gate_passes set valid_from=now()-interval '2 hours',valid_until=now()-interval '1 hour' where id=$1",
      [pass]
    );
    await actor(ids.student);
    token = (await rpc<{ token: string }>('issue_qr', [pass])).token;
    await actor(ids.guard);
    const verified = await rpc<{ action: string; late: boolean }>('guard_verify_limited', [token]);
    assert.equal(verified.action, 'RETURN');
    assert.equal(verified.late, true);
    const returned = await rpc<{ direction: string; late: boolean }>('confirm_gate', [
      token,
      ids.gate,
      'RETURN',
      crypto.randomUUID(),
    ]);
    assert.equal(returned.late, true);
    await rejected(
      () => rpc('confirm_gate', [token, ids.gate, 'RETURN', crypto.randomUUID()]),
      /INVALID_TOKEN/
    );
    await actor(ids.warden);
    assert.equal(
      (await db.query("select * from gate_passes where id=$1 and movement='OUTSIDE'", [pass])).rows
        .length,
      0
    );
  });
  await test('completed pass cannot authorize another exit', async () => {
    await actor(ids.student);
    await rejected(() => rpc('issue_qr', [pass]), /INVALID_PASS/);
  });
  await test('second-stage rejection cannot generate a pass', async () => {
    await actor(ids.student);
    const req = await rpc<string>('submit_request', [JSON.stringify(base(6))]);
    const s = (
      await db.query<{ id: string }>(
        'select id from approval_steps where request_id=$1 order by stage_number',
        [req]
      )
    ).rows;
    await actor(ids.faculty);
    await rpc('decide_approval', [s[0].id, 'APPROVED', '']);
    await actor(ids.warden);
    await rpc('decide_approval', [s[1].id, 'REJECTED', 'Institutional restriction']);
    assert.equal(
      (await db.query('select * from gate_passes where request_id=$1', [req])).rows.length,
      0
    );
  });
  await test('withdrawal closes every pending step', async () => {
    await actor(ids.student);
    const req = await rpc<string>('submit_request', [JSON.stringify(base(7))]);
    await rpc('withdraw_request', [req]);
    assert.equal(
      (
        await db.query(
          "select * from approval_steps where request_id=$1 and status in ('PENDING','WAITING')",
          [req]
        )
      ).rows.length,
      0
    );
  });
  await test('parallel stage requires every decision before pass issuance', async () => {
    await actor(ids.admin);
    await rpc('admin_policy', [
      JSON.stringify({
        name: 'Parallel test',
        priority: 5,
        conditions: { leave_type: 'ACADEMIC_OUTPASS', residency_type: 'HOSTELLER', min_hours: 1 },
        stages: [
          { stage: 1, role: 'FACULTY' },
          { stage: 1, role: 'WARDEN' },
        ],
        active: true,
      }),
    ]);
    await actor(ids.student);
    const req = await rpc<string>('submit_request', [JSON.stringify(base(10))]);
    const s = (
      await db.query<{ id: string; approver_role: string }>(
        'select id,approver_role from approval_steps where request_id=$1',
        [req]
      )
    ).rows;
    await actor(ids.faculty);
    await rpc('decide_approval', [
      s.find((s) => s.approver_role === 'FACULTY')!.id,
      'APPROVED',
      '',
    ]);
    assert.equal(
      (await db.query('select * from gate_passes where request_id=$1', [req])).rows.length,
      0
    );
    await actor(ids.warden);
    await rpc('decide_approval', [s.find((s) => s.approver_role === 'WARDEN')!.id, 'APPROVED', '']);
    assert.equal(
      (await db.query('select * from gate_passes where request_id=$1', [req])).rows.length,
      1
    );
  });
  await test('expired credential cannot authorize movement and failed attempts persist rate budget', async () => {
    await actor(ids.student);
    const fresh = await rpc<{ token: string }>('issue_qr', [
      (
        await db.query<{ id: string }>(
          "select id from gate_passes where movement='NOT_EXITED' limit 1"
        )
      ).rows[0].id,
    ]);
    await root();
    await db.query(
      "update gate_qr_tokens set expires_at=now()-interval '1 second' where token_hash=encode(sha256(convert_to($1,'UTF8')),'hex')",
      [fresh.token]
    );
    await actor(ids.guard);
    const checked = await rpc<{ error: string }>('guard_verify_limited', [fresh.token]);
    assert.match(checked.error, /INVALID_TOKEN/);
    await rejected(
      () => rpc('confirm_gate', [fresh.token, ids.gate, 'EXIT', crypto.randomUUID()]),
      /INVALID_TOKEN/
    );
    await rejected(
      () =>
        db.query('select public.confirm_gate($1,$2,$3,$4)', [
          fresh.token,
          ids.gate,
          'EXIT',
          crypto.randomUUID(),
        ]),
      /permission denied/
    );
    await root();
    assert.ok(
      (
        await db.query<{ count: number }>(
          "select count from rate_limits where actor_id=$1 and bucket='gate'",
          [ids.guard]
        )
      ).rows[0].count >= 2
    );
  });
  await test('rejected extension leaves deadline unchanged', async () => {
    await actor(ids.student);
    const row = (
      await db.query<{ id: string; expected_return_at: string }>(
        "select r.id,r.expected_return_at from leave_requests r join gate_passes p on p.request_id=r.id where p.movement='NOT_EXITED' limit 1"
      )
    ).rows[0];
    const requested = new Date(ms(row.expected_return_at) + 3600000).toISOString();
    const extension = await rpc<string>('request_extension', [
      row.id,
      requested,
      'A longer appointment requires extra time.',
    ]);
    await actor(ids.warden);
    await rpc('decide_extension', [
      extension,
      'REJECTED',
      'The requested extension is unavailable.',
    ]);
    const after = (
      await db.query<{ expected_return_at: string }>(
        'select expected_return_at from leave_requests where id=$1',
        [row.id]
      )
    ).rows[0];
    assert.equal(ms(after.expected_return_at), ms(row.expected_return_at));
  });
  await test('no exit before the authorized departure window', async () => {
    await actor(ids.student);
    const row = (
      await db.query<{ id: string }>(
        "select id from gate_passes where movement='NOT_EXITED' limit 1"
      )
    ).rows[0];
    const fresh = await rpc<{ token: string }>('issue_qr', [row.id]);
    await actor(ids.guard);
    assert.match(
      (await rpc<{ error: string }>('guard_verify_limited', [fresh.token])).error,
      /INVALID_PASS/
    );
  });
  await test('new policy version preserves prior snapshot', async () => {
    await actor(ids.admin);
    await rpc('admin_policy', [
      JSON.stringify({
        name: 'Hosteller academic',
        priority: 100,
        conditions: { leave_type: 'ACADEMIC_OUTPASS', residency_type: 'HOSTELLER' },
        stages: [{ stage: 1, role: 'WARDEN' }],
        active: true,
      }),
    ]);
    const r = await db.query<{ policy_version: number; policy_snapshot: { version: number } }>(
      'select policy_version,policy_snapshot from leave_requests where id=$1',
      [request]
    );
    assert.equal(r.rows[0].policy_version, 1);
    assert.equal(r.rows[0].policy_snapshot.version, 1);
  });
  await test('admin analytics return real aggregates and audit is append-only', async () => {
    await actor(ids.admin);
    const report = await rpc<{ total: number }>('admin_analytics', [JSON.stringify({})]);
    assert.equal(Number(report.total), 5);
    assert.ok((await db.query('select * from audit_logs')).rows.length >= 15);
    await rejected(() => db.query('delete from audit_logs'), /permission denied/);
    await actor(ids.student);
    assert.equal((await db.query('select * from audit_logs')).rows.length, 0);
  });
  type Metrics = Record<string, number | string>;
  const metrics = async () => rpc<Metrics>('workspace_metrics');
  const passFor = async (req: string) => {
    await root();
    return (await db.query<{ id: string }>('select id from gate_passes where request_id=$1', [req]))
      .rows[0]?.id;
  };
  let shortRequest = '';
  await test('duration-escalating extension re-routes and keeps the original snapshot', async () => {
    await actor(ids.admin);
    await rpc('admin_policy', [
      JSON.stringify({
        name: 'Short academic',
        priority: 1,
        conditions: { leave_type: 'ACADEMIC_OUTPASS', residency_type: 'HOSTELLER', max_hours: 3 },
        stages: [{ stage: 1, role: 'FACULTY' }],
        active: true,
      }),
    ]);
    await actor(ids.student);
    shortRequest = await rpc<string>('submit_request', [JSON.stringify(base(12))]);
    const step = (
      await db.query<{ id: string }>('select id from approval_steps where request_id=$1', [
        shortRequest,
      ])
    ).rows;
    assert.equal(step.length, 1);
    await actor(ids.faculty);
    await rpc('decide_approval', [step[0].id, 'APPROVED', 'Short trip']);
    assert.ok(await passFor(shortRequest));
    await actor(ids.student);
    const original = (
      await db.query<{ starts_at: string; expected_return_at: string }>(
        'select starts_at,expected_return_at from leave_requests where id=$1',
        [shortRequest]
      )
    ).rows[0];
    const target = new Date(ms(original.starts_at) + 6 * 3600000).toISOString();
    const extension = await rpc<string>('request_extension', [
      shortRequest,
      target,
      'The appointment now needs most of the day.',
    ]);
    await root();
    const routed = (
      await db.query<{ approver_role: string; status: string }>(
        'select approver_role,status from extension_steps where extension_id=$1 order by approver_role',
        [extension]
      )
    ).rows;
    assert.deepEqual(
      routed.map((s) => s.approver_role),
      ['FACULTY', 'WARDEN']
    );
    const snap = (
      await db.query<{ name: string; snapshot: { name: string }; total_hours: string }>(
        'select r.policy_snapshot->>$2 as name,e.policy_snapshot as snapshot,e.total_hours from leave_requests r join leave_extensions e on e.request_id=r.id where e.id=$1',
        [extension, 'name']
      )
    ).rows[0];
    assert.equal(snap.name, 'Short academic');
    assert.equal(snap.snapshot.name, 'Parallel test');
    assert.equal(Math.round(Number(snap.total_hours)), 6);
    await actor(ids.faculty);
    await rpc('decide_extension', [extension, 'APPROVED', 'Academic side agrees']);
    await root();
    assert.equal(
      ms(
        (
          await db.query<{ valid_until: string }>(
            'select valid_until from gate_passes where request_id=$1',
            [shortRequest]
          )
        ).rows[0].valid_until
      ),
      ms(original.expected_return_at)
    );
    await actor(ids.warden);
    await rpc('decide_extension', [extension, 'APPROVED', 'Residence agrees']);
    await root();
    const done = (
      await db.query<{ expected_return_at: string; valid_until: string; version: number }>(
        'select r.expected_return_at,p.valid_until,r.policy_version as version from leave_requests r join gate_passes p on p.request_id=r.id where r.id=$1',
        [shortRequest]
      )
    ).rows[0];
    assert.equal(ms(done.expected_return_at), ms(target));
    assert.equal(ms(done.valid_until), ms(target));
    assert.equal(done.version, 1);
  });
  await test('expired unused pass is not active, cannot issue QR and cannot be revived', async () => {
    await actor(ids.student);
    const req = await rpc<string>('submit_request', [JSON.stringify(base(13))]);
    const s = (
      await db.query<{ id: string }>('select id from approval_steps where request_id=$1', [req])
    ).rows[0];
    await actor(ids.faculty);
    await rpc('decide_approval', [s.id, 'APPROVED', '']);
    const pass = await passFor(req);
    await actor(ids.student);
    const before = await metrics();
    await root();
    await db.query(
      "update gate_passes set valid_from=now()-interval '3 hours',valid_until=now()-interval '2 hours' where id=$1",
      [pass]
    );
    await actor(ids.student);
    const after = await metrics();
    assert.equal(Number(after.active), Number(before.active) - 1);
    assert.equal(Number(after.expired), Number(before.expired) + 1);
    await rejected(() => rpc('issue_qr', [pass]), /INVALID_PASS/);
    await rejected(
      () =>
        rpc('request_extension', [
          req,
          new Date(Date.now() + 3600000).toISOString(),
          'Trying to revive an expired pass.',
        ]),
      /PASS_EXPIRED/
    );
    await actor(ids.guard);
    assert.equal(
      (await rpc<unknown[]>('guard_lookup', ['TEST001'])).filter(
        (p) => (p as { pass_id: string }).pass_id === pass
      ).length,
      0
    );
  });
  await test('overdue OUTSIDE pass stays active, counts as overdue and can still return', async () => {
    const pass = await passFor(shortRequest);
    await root();
    await db.query(
      "update gate_passes set valid_from=now()-interval '1 hour',valid_until=now()+interval '1 hour' where id=$1",
      [pass]
    );
    await actor(ids.student);
    const exit = (await rpc<{ token: string }>('issue_qr', [pass])).token;
    await actor(ids.guard);
    await rpc('confirm_gate', [exit, ids.gate, 'EXIT', crypto.randomUUID()]);
    await root();
    await db.query("update gate_passes set valid_until=now()-interval '1 minute' where id=$1", [
      pass,
    ]);
    await actor(ids.warden);
    const m = await metrics();
    assert.ok(Number(m.outside) >= 1 && Number(m.overdue) >= 1 && Number(m.active) >= 1);
    await actor(ids.guard);
    const found = (
      await rpc<
        {
          pass_id: string;
          next_action: string;
          late: boolean;
          reason?: string;
          destination?: string;
        }[]
      >('guard_lookup', ['TEST001'])
    ).find((p) => p.pass_id === pass)!;
    assert.equal(found.next_action, 'RETURN');
    assert.equal(found.late, true);
    assert.equal(found.reason, undefined);
    assert.equal(found.destination, undefined);
    await rejected(() => rpc('guard_lookup', ['ab']), /INVALID_INPUT/);
    await actor(ids.student);
    await rejected(() => rpc('guard_lookup', ['TEST001']), /FORBIDDEN/);
    const back = (await rpc<{ token: string }>('issue_qr', [pass])).token;
    await actor(ids.guard);
    const returned = await rpc<{ late: boolean }>('confirm_gate', [
      back,
      ids.gate,
      'RETURN',
      crypto.randomUUID(),
    ]);
    assert.equal(returned.late, true);
  });
  let openRequest = '';
  await test('admin reassigns only open steps to a scoped approver', async () => {
    await actor(ids.student);
    openRequest = await rpc<string>('submit_request', [JSON.stringify(base(14))]);
    const step = (
      await db.query<{ id: string }>('select id from approval_steps where request_id=$1', [
        openRequest,
      ])
    ).rows[0].id;
    await actor(ids.faculty);
    await rejected(
      () => rpc('admin_reassign', ['APPROVAL', step, ids.stranger, 'Faculty on leave']),
      /FORBIDDEN/
    );
    await actor(ids.admin);
    await rejected(
      () => rpc('admin_reassign', ['APPROVAL', step, ids.student, 'Self approval attempt']),
      /FORBIDDEN/
    );
    await rejected(
      () => rpc('admin_reassign', ['APPROVAL', step, ids.otherWarden, 'Wrong role for stage']),
      /INVALID_ROLE/
    );
    await rejected(
      () => rpc('admin_reassign', ['APPROVAL', step, ids.stranger, 'no']),
      /INVALID_INPUT/
    );
    await rpc('admin_reassign', ['APPROVAL', step, ids.stranger, 'Faculty on leave this week']);
    await actor(ids.faculty);
    await rejected(() => rpc('decide_approval', [step, 'APPROVED', '']), /FORBIDDEN/);
    await actor(ids.stranger);
    assert.equal(
      (await db.query('select id from leave_requests where id=$1', [openRequest])).rows.length,
      1
    );
    await actor(ids.admin);
    assert.ok(
      (
        await db.query("select 1 from audit_logs where action='STEP_REASSIGNED' and entity_id=$1", [
          step,
        ])
      ).rows.length === 1
    );
  });
  await test('timetable conflicts are visible to readers of the request only', async () => {
    await actor(ids.admin);
    const start = (
      await db.query<{ dow: number }>(
        "select extract(isodow from (starts_at at time zone 'Asia/Kolkata'))::int as dow from leave_requests where id=$1",
        [openRequest]
      )
    ).rows[0].dow;
    const added = await rpc<number>('admin_timetable', [
      'import',
      JSON.stringify([
        {
          department_id: ids.department,
          weekday: start,
          starts_at: '00:00',
          ends_at: '23:59',
          title: 'Test lecture block',
        },
      ]),
    ]);
    assert.equal(added, 1);
    await rejected(
      () =>
        rpc('admin_timetable', [
          'import',
          JSON.stringify([{ weekday: 9, starts_at: '09:00', ends_at: '10:00', title: 'Bad' }]),
        ]),
      /weekday|check/
    );
    await actor(ids.stranger);
    const conflicts = await rpc<{ title: string }[]>('request_timetable_conflicts', [openRequest]);
    assert.ok(conflicts.some((c) => c.title === 'Test lecture block'));
    await actor(ids.otherWarden);
    await rejected(() => rpc('request_timetable_conflicts', [openRequest]), /FORBIDDEN/);
  });
  await test('attachment registration is owner-only, pending-only and path-bound', async () => {
    await actor(ids.student);
    const good = `${openRequest}/${crypto.randomUUID()}.pdf`;
    await rpc('register_attachment', [openRequest, good, 'note.pdf', 'application/pdf', 1024]);
    await rejected(
      () =>
        rpc('register_attachment', [
          openRequest,
          `${crypto.randomUUID()}/${crypto.randomUUID()}.pdf`,
          'x.pdf',
          'application/pdf',
          10,
        ]),
      /INVALID_INPUT/
    );
    await rejected(
      () =>
        rpc('register_attachment', [
          openRequest,
          `${openRequest}/${crypto.randomUUID()}.pdf`,
          'x.exe',
          'application/x-msdownload',
          10,
        ]),
      /check/
    );
    await actor(ids.day);
    await rejected(
      () =>
        rpc('register_attachment', [
          openRequest,
          `${openRequest}/${crypto.randomUUID()}.pdf`,
          'x.pdf',
          'application/pdf',
          10,
        ]),
      /FORBIDDEN/
    );
    await actor(ids.stranger);
    assert.equal(
      (await db.query('select * from request_attachments where request_id=$1', [openRequest])).rows
        .length,
      1
    );
    await actor(ids.otherWarden);
    assert.equal((await db.query('select * from request_attachments')).rows.length, 0);
  });
  await test('workspace metrics are scoped by RLS and history computed field works', async () => {
    await actor(ids.day);
    const m = await metrics();
    assert.equal(Number(m.total), 1);
    assert.equal(Number(m.outside), 0);
    await actor(ids.student);
    const complete = await db.query<{ done: boolean }>(
      'select public.journey_complete(r) as done from leave_requests r where id=$1',
      [request]
    );
    assert.equal(complete.rows[0].done, true);
  });
  await test('email queue and invitation provisioning are service-role only', async () => {
    await actor(ids.student);
    await rejected(() => rpc('claim_email_batch', [5]), /permission denied/);
    await db.exec('reset role');
    await db.exec('set role service_role');
    const batch = await db.query<{ id: string; email: string }>(
      'select * from public.claim_email_batch(5)'
    );
    assert.ok(batch.rows.length > 0 && batch.rows.every((r) => r.email.endsWith('@example.test')));
    const marked = await db.query<{ n: number }>('select public.mark_emailed($1) as n', [
      batch.rows.map((r) => r.id),
    ]);
    assert.equal(marked.rows[0].n, batch.rows.length);
    const invited = crypto.randomUUID();
    await root();
    await db.query('insert into auth.users(id) values($1)', [invited]);
    await db.exec('set role service_role');
    const payload = {
      email: 'new.faculty@example.test',
      full_name: 'Invited Faculty',
      role: 'FACULTY',
      scope_type: 'INSTITUTION',
      scope_id: null,
    };
    await rejected(
      () =>
        db.query('select public.admin_provision($1,$2,$3)', [
          ids.student,
          invited,
          JSON.stringify(payload),
        ]),
      /FORBIDDEN/
    );
    await db.query('select public.admin_provision($1,$2,$3)', [
      ids.admin,
      invited,
      JSON.stringify(payload),
    ]);
    await root();
    assert.equal(
      (await db.query("select 1 from user_roles where user_id=$1 and role='FACULTY'", [invited]))
        .rows.length,
      1
    );
  });
  await test('academic outpass enforces same-day 07:00-22:00 window and extension cap', async () => {
    await actor(ids.admin);
    const currentSettings = (
      await db.query<{ outpass_start_time: string; outpass_end_time: string }>(
        'select outpass_start_time::text, outpass_end_time::text from institution_settings'
      )
    ).rows[0];
    assert.equal(currentSettings.outpass_start_time.slice(0, 5), '07:00');
    assert.equal(currentSettings.outpass_end_time.slice(0, 5), '22:00');
    await rejected(
      () =>
        rpc('admin_settings', [
          JSON.stringify({
            timezone: 'Asia/Kolkata',
            max_days: 14,
            token_seconds: 90,
            emergency_contact_required: false,
            blocked_dates: [],
            timetable_source: null,
            reminder_minutes: 30,
            outpass_start_time: '22:00',
            outpass_end_time: '07:00',
          }),
        ]),
      /INVALID_SETTINGS/
    );
    await actor(ids.student);
    const futureDate = zonedParts(Date.now() + 20 * 86400000, 'Asia/Kolkata').date;
    const nextDate = zonedParts(Date.now() + 21 * 86400000, 'Asia/Kolkata').date;
    await rejected(
      () =>
        rpc('submit_request', [
          JSON.stringify({
            ...base(20),
            starts_at: zonedToIso(futureDate, '06:30', 'Asia/Kolkata'),
            expected_return_at: zonedToIso(futureDate, '09:00', 'Asia/Kolkata'),
          }),
        ]),
      /OUTPASS_HOURS/
    );
    await rejected(
      () =>
        rpc('submit_request', [
          JSON.stringify({
            ...base(20),
            starts_at: zonedToIso(futureDate, '20:00', 'Asia/Kolkata'),
            expected_return_at: zonedToIso(futureDate, '22:15', 'Asia/Kolkata'),
          }),
        ]),
      /OUTPASS_HOURS/
    );
    await rejected(
      () =>
        rpc('submit_request', [
          JSON.stringify({
            ...base(20),
            starts_at: zonedToIso(futureDate, '21:00', 'Asia/Kolkata'),
            expected_return_at: zonedToIso(nextDate, '09:00', 'Asia/Kolkata'),
          }),
        ]),
      /INVALID_TIME/
    );
    const sameDayReq = await rpc<string>('submit_request', [
      JSON.stringify({
        ...base(20),
        starts_at: zonedToIso(futureDate, '07:00', 'Asia/Kolkata'),
        expected_return_at: zonedToIso(futureDate, '18:00', 'Asia/Kolkata'),
      }),
    ]);
    const stepsForDay = (
      await db.query<{ id: string; approver_role: string }>(
        'select id,approver_role from approval_steps where request_id=$1 order by stage_number',
        [sameDayReq]
      )
    ).rows;
    await actor(ids.faculty);
    await rpc('decide_approval', [
      stepsForDay.find((x) => x.approver_role === 'FACULTY')!.id,
      'APPROVED',
      '',
    ]);
    await actor(ids.warden);
    await rpc('decide_approval', [
      stepsForDay.find((x) => x.approver_role === 'WARDEN')!.id,
      'APPROVED',
      '',
    ]);
    await actor(ids.student);
    await rejected(
      () =>
        rpc('request_extension', [
          sameDayReq,
          zonedToIso(futureDate, '22:30', 'Asia/Kolkata'),
          'Trying to extend outpass past 10 PM.',
        ]),
      /OUTPASS_HOURS/
    );
    await rejected(
      () =>
        rpc('request_extension', [
          sameDayReq,
          zonedToIso(nextDate, '08:00', 'Asia/Kolkata'),
          'Trying to extend outpass to next day.',
        ]),
      /INVALID_TIME/
    );
    const validExt = await rpc<string>('request_extension', [
      sameDayReq,
      zonedToIso(futureDate, '22:00', 'Asia/Kolkata'),
      'Same-day extension up to 10 PM college limit.',
    ]);
    assert.ok(validExt);
  });
  await test('disabled accounts cannot access records or mutate', async () => {
    await root();
    await db.query("update profiles set account_status='DISABLED' where id=$1", [ids.student]);
    await actor(ids.student);
    assert.equal((await db.query('select * from leave_requests')).rows.length, 0);
    await rejected(() => rpc('submit_request', [JSON.stringify(base(9))]), /FORBIDDEN/);
  });
  await test('unauthenticated identity cannot inherit table access', async () => {
    await actor(null);
    assert.equal((await db.query('select * from leave_requests')).rows.length, 0);
    await rejected(
      () => rpc('admin_manage', ['department', JSON.stringify({ name: 'Attack' })]),
      /FORBIDDEN/
    );
  });
  console.log(
    `\n${checks} database checks passed. Embedded PostgreSQL; live multi-connection concurrency and Supabase Auth/Realtime remain external checks.`
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  const detail = error as {
    position?: number;
    query?: string;
    internalPosition?: number;
    internalQuery?: string;
  };
  if (detail.query && detail.position)
    console.error(
      detail.query.slice(Math.max(0, Number(detail.position) - 150), Number(detail.position) + 100)
    );
  if (detail.internalQuery && detail.internalPosition)
    console.error(
      detail.internalQuery.slice(
        Math.max(0, Number(detail.internalPosition) - 150),
        Number(detail.internalPosition) + 100
      )
    );
  process.exitCode = 1;
} finally {
  await db.close();
}
