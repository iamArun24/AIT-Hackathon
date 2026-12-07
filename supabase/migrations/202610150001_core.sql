-- CampusFlow: all privileged transitions are transactional RPCs. UTC storage; institutional display timezone.
create type public.app_role as enum ('STUDENT','FACULTY','WARDEN','GUARD','ADMIN');
create table public.departments (id uuid primary key default gen_random_uuid(), name text not null unique);
create table public.hostels (id uuid primary key default gen_random_uuid(), name text not null unique);
create table public.rooms (id uuid primary key default gen_random_uuid(), hostel_id uuid not null references public.hostels, name text not null, unique(hostel_id,name));
create table public.campus_gates (id uuid primary key default gen_random_uuid(), name text not null unique, active boolean not null default true);
create table public.profiles (
 id uuid primary key references auth.users on delete restrict, full_name text not null, email text not null,
 roll_number text unique, department_id uuid references public.departments, year smallint check(year between 1 and 8), section text,
 residency_type text not null default 'DAY_SCHOLAR' check(residency_type in ('HOSTELLER','DAY_SCHOLAR')),
 hostel_id uuid references public.hostels, room_id uuid references public.rooms, photo_url text, phone text,
 account_status text not null default 'ACTIVE' check(account_status in ('ACTIVE','DISABLED')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(residency_type <> 'HOSTELLER' or hostel_id is not null)
);
create table public.user_roles (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles, role public.app_role not null,
 scope_type text not null default 'INSTITUTION' check(scope_type in ('INSTITUTION','HOSTEL','DEPARTMENT','GATE')),
 scope_id uuid, active boolean not null default true, created_at timestamptz not null default now(),
 check((scope_type='INSTITUTION')=(scope_id is null)), unique nulls not distinct(user_id,role,scope_type,scope_id)
);
create table public.approver_assignments (
 id uuid primary key default gen_random_uuid(), approver_id uuid not null references public.profiles, role public.app_role not null check(role in ('FACULTY','WARDEN')),
 student_id uuid references public.profiles, hostel_id uuid references public.hostels, department_id uuid references public.departments,
 active boolean not null default true, created_at timestamptz not null default now(),
 check(num_nonnulls(student_id,hostel_id,department_id)=1)
);
create table public.leave_categories (id uuid primary key default gen_random_uuid(), name text not null unique, sensitive boolean not null default false, active boolean not null default true);
create table public.workflow_policies (
 id uuid primary key default gen_random_uuid(), name text not null, version integer not null check(version>0), priority integer not null default 100,
 conditions jsonb not null, stages jsonb not null, active boolean not null default true, effective_from timestamptz not null default now(),
 created_by uuid references public.profiles, created_at timestamptz not null default now(), unique(name,version),
 check(jsonb_typeof(conditions)='object'), check(jsonb_typeof(stages)='array' and jsonb_array_length(stages) between 1 and 10)
);
create table public.institution_settings (
 id boolean primary key default true check(id), timezone text not null default 'Asia/Kolkata', max_days integer not null default 14 check(max_days between 1 and 365),
 token_seconds integer not null default 90 check(token_seconds between 30 and 300), emergency_contact_required boolean not null default false,
 blocked_dates jsonb not null default '[]', timetable_source text, reminder_minutes integer not null default 30 check(reminder_minutes between 0 and 1440)
);
insert into public.institution_settings(id) values(true);
create table public.leave_requests (
 id uuid primary key default gen_random_uuid(), reference bigint generated always as identity unique, student_id uuid not null references public.profiles,
 leave_type text not null check(leave_type in ('HOSTEL_LEAVE','ACADEMIC_OUTPASS')), category_id uuid not null references public.leave_categories,
 reason text not null check(length(trim(reason)) between 10 and 2000), destination text not null check(length(trim(destination)) between 2 and 300),
 starts_at timestamptz not null, expected_return_at timestamptz not null, emergency_contact text,
 status text not null default 'PENDING' check(status in ('PENDING','APPROVED','REJECTED','WITHDRAWN','CANCELLED')),
 priority text not null default 'NORMAL' check(priority in ('NORMAL','EMERGENCY')), policy_id uuid not null references public.workflow_policies,
 policy_version integer not null, policy_snapshot jsonb not null, idempotency_key uuid not null,
 submitted_at timestamptz not null default now(), finalized_at timestamptz, updated_at timestamptz not null default now(),
 check(expected_return_at>starts_at), unique(student_id,idempotency_key)
);
create table public.approval_steps (
 id uuid primary key default gen_random_uuid(), request_id uuid not null references public.leave_requests, stage_number integer not null check(stage_number>0),
 approver_role public.app_role not null check(approver_role in ('FACULTY','WARDEN')), assigned_approver_id uuid not null references public.profiles,
 status text not null check(status in ('WAITING','PENDING','APPROVED','REJECTED','CANCELLED')), decision_remarks text,
 activated_at timestamptz, decided_at timestamptz, unique(request_id,stage_number,assigned_approver_id)
);
create table public.approval_decisions (
 id uuid primary key default gen_random_uuid(), step_id uuid not null unique references public.approval_steps, actor_id uuid not null references public.profiles,
 decision text not null check(decision in ('APPROVED','REJECTED')), remarks text, decided_at timestamptz not null default now()
);
create table public.gate_passes (
 id uuid primary key default gen_random_uuid(), request_id uuid not null unique references public.leave_requests, student_id uuid not null references public.profiles,
 pass_status text not null default 'ISSUED' check(pass_status in ('ISSUED','ACTIVE','COMPLETED','REVOKED')),
 movement text not null default 'NOT_EXITED' check(movement in ('NOT_EXITED','OUTSIDE','RETURNED')),
 valid_from timestamptz not null, valid_until timestamptz not null, issued_at timestamptz not null default now(), revoked_at timestamptz, completed_at timestamptz,
 check(valid_until>valid_from), check(movement<>'RETURNED' or pass_status='COMPLETED')
);
create unique index one_outside_pass_per_student on public.gate_passes(student_id) where movement='OUTSIDE';
create table public.gate_qr_tokens (
 id uuid primary key default gen_random_uuid(), pass_id uuid not null references public.gate_passes,
 token_hash text not null unique, expires_at timestamptz not null, consumed_at timestamptz, created_at timestamptz not null default now()
);
create table public.gate_events (
 id uuid primary key default gen_random_uuid(), pass_id uuid not null references public.gate_passes, student_id uuid not null references public.profiles,
 guard_id uuid not null references public.profiles, gate_id uuid not null references public.campus_gates,
 direction text not null check(direction in ('EXIT','RETURN')), recorded_at timestamptz not null default now(), late boolean not null default false,
 token_id uuid not null unique references public.gate_qr_tokens, command_id uuid not null, unique(pass_id,direction), unique(guard_id,command_id)
);
create table public.leave_extensions (
 id uuid primary key default gen_random_uuid(), request_id uuid not null references public.leave_requests, requested_return_at timestamptz not null,
 reason text not null check(length(reason) between 10 and 2000), status text not null default 'PENDING' check(status in ('PENDING','APPROVED','REJECTED')),
 assigned_approver_id uuid not null references public.profiles, decided_by uuid references public.profiles, remarks text, created_at timestamptz not null default now(), decided_at timestamptz
);
create unique index one_pending_extension on public.leave_extensions(request_id) where status='PENDING';
create table public.notifications (
 id uuid primary key default gen_random_uuid(), recipient_id uuid not null references public.profiles, title text not null, message text not null,
 related_entity_id uuid, notification_type text not null default 'WORKFLOW', read_at timestamptz, created_at timestamptz not null default now(), dedupe_key text unique
);
create table public.audit_logs (
 id uuid primary key default gen_random_uuid(), actor_id uuid references public.profiles, action text not null, entity_type text not null,
 entity_id uuid, previous_state jsonb, new_state jsonb, occurred_at timestamptz not null default now(), explanation text
);
create table public.rate_limits (actor_id uuid not null, bucket text not null, window_start timestamptz not null, count integer not null, primary key(actor_id,bucket,window_start));
create index requests_student_time on public.leave_requests(student_id,submitted_at desc);
create index requests_status_time on public.leave_requests(status,submitted_at desc);
create index steps_assignee_status on public.approval_steps(assigned_approver_id,status);
create index assignments_scope on public.approver_assignments(student_id,hostel_id,department_id) where active;
create index pass_movement_deadline on public.gate_passes(movement,valid_until);
create index token_expiry on public.gate_qr_tokens(expires_at);
create index notifications_recipient_time on public.notifications(recipient_id,created_at desc);
create index events_time on public.gate_events(recorded_at desc);
create index audit_time on public.audit_logs(occurred_at desc);

create function public.has_role(wanted public.app_role) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select 1 from public.user_roles r join public.profiles p on p.id=r.user_id where r.user_id=auth.uid() and r.role=wanted and r.active and p.account_status='ACTIVE')
$$;
create function public.actor_ok() returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select 1 from public.profiles where id=auth.uid() and account_status='ACTIVE')
$$;
create function public.in_scope(wanted public.app_role, target uuid, hostel uuid, department uuid, gate uuid default null) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select 1 from public.user_roles r join public.profiles p on p.id=r.user_id where r.user_id=target and r.role=wanted and r.active and p.account_status='ACTIVE' and
 (r.scope_type='INSTITUTION' or (r.scope_type='HOSTEL' and r.scope_id=hostel) or (r.scope_type='DEPARTMENT' and r.scope_id=department) or (r.scope_type='GATE' and r.scope_id=gate)))
$$;
create function public.is_admin() returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select public.in_scope('ADMIN',auth.uid(),null,null,null)
$$;
create function public.can_read_request(target uuid) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select public.actor_ok() and exists(select 1 from public.leave_requests r join public.profiles p on p.id=r.student_id where r.id=target and
 (r.student_id=auth.uid() or public.is_admin() or public.in_scope('WARDEN',auth.uid(),p.hostel_id,null) or exists(select 1 from public.approval_steps s where s.request_id=r.id and s.assigned_approver_id=auth.uid() and public.in_scope(s.approver_role,auth.uid(),p.hostel_id,p.department_id))))
$$;
create function public.can_read_profile(target uuid) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select public.actor_ok() and (target=auth.uid() or public.is_admin() or exists(select 1 from public.profiles p where p.id=target and public.in_scope('WARDEN',auth.uid(),p.hostel_id,null)) or exists(select 1 from public.leave_requests r where r.student_id=target and public.can_read_request(r.id)))
$$;
create function public.log_event(action_name text, kind text, target uuid, before_state jsonb default null, after_state jsonb default null, explanation text default null) returns void language sql security definer set search_path=public,pg_temp as $$
 insert into public.audit_logs(actor_id,action,entity_type,entity_id,previous_state,new_state,explanation) values(auth.uid(),action_name,kind,target,before_state,after_state,explanation)
$$;
create function public.notify(recipient uuid,title_text text,message_text text,target uuid) returns void language sql security definer set search_path=public,pg_temp as $$
 insert into public.notifications(recipient_id,title,message,related_entity_id) values(recipient,title_text,message_text,target)
$$;
create function public.throttle(bucket_name text, max_count integer) returns void language plpgsql security definer set search_path=public,pg_temp as $$
 declare n integer; begin
 if not public.actor_ok() then raise exception 'UNAUTHORIZED: An active account is required.'; end if;
 insert into public.rate_limits values(auth.uid(),bucket_name,date_trunc('minute',now()),1) on conflict(actor_id,bucket,window_start) do update set count=public.rate_limits.count+1 returning count into n;
 if n>max_count then raise exception 'RATE_LIMITED: Too many attempts. Try again in a minute.'; end if;
 end
$$;
create function public.resolve_approver(wanted public.app_role, student public.profiles) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
 declare ids uuid[]; begin
 select array_agg(approver_id) into ids from (select distinct a.approver_id, case when a.student_id is not null then 1 when a.hostel_id is not null then 2 else 3 end as rank from public.approver_assignments a
 where a.active and a.role=wanted and (a.student_id=student.id or a.hostel_id=student.hostel_id or a.department_id=student.department_id)
 and public.in_scope(wanted,a.approver_id,student.hostel_id,student.department_id)) x
 where rank=(select min(case when a.student_id is not null then 1 when a.hostel_id is not null then 2 else 3 end) from public.approver_assignments a where a.active and a.role=wanted and (a.student_id=student.id or a.hostel_id=student.hostel_id or a.department_id=student.department_id) and public.in_scope(wanted,a.approver_id,student.hostel_id,student.department_id));
 if coalesce(array_length(ids,1),0)<>1 then raise exception 'MISSING_APPROVER: Exactly one active, scoped % assignment is required.',wanted; end if;
 return ids[1]; end
$$;

-- Structured policy conditions have no expression evaluation. Same matcher is mirrored in unit tests.
create function public.policy_matches(c jsonb, student public.profiles, kind text, hours numeric, emergency boolean) returns boolean language sql immutable as $$
 select (not c ? 'leave_type' or c->>'leave_type'=kind)
 and (not c ? 'residency_type' or c->>'residency_type'=student.residency_type)
 and (not c ? 'department_id' or c->>'department_id'=student.department_id::text)
 and (not c ? 'hostel_id' or c->>'hostel_id'=student.hostel_id::text)
 and (not c ? 'min_hours' or hours>=(c->>'min_hours')::numeric)
 and (not c ? 'max_hours' or hours<=(c->>'max_hours')::numeric)
 and (not c ? 'emergency' or (c->>'emergency')::boolean=emergency)
$$;

create function public.submit_request(payload jsonb) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
 declare student public.profiles; settings public.institution_settings; pol public.workflow_policies; req uuid; existing public.leave_requests; st jsonb; assignee uuid; start_time timestamptz; return_time timestamptz; hours numeric; emergency boolean; kind text;
 begin
 if not public.has_role('STUDENT') then raise exception 'FORBIDDEN: Student access is required.'; end if;
 select * into student from public.profiles where id=auth.uid() for update;
 select * into existing from public.leave_requests where student_id=auth.uid() and idempotency_key=(payload->>'idempotency_key')::uuid;
 if found then
 if existing.leave_type<>payload->>'leave_type' or existing.category_id<>(payload->>'category_id')::uuid or existing.reason<>payload->>'reason' or existing.destination<>payload->>'destination' or existing.starts_at<>(payload->>'starts_at')::timestamptz or existing.expected_return_at<>(payload->>'expected_return_at')::timestamptz or (existing.emergency_contact is distinct from (payload->>'emergency_contact')) or existing.priority<>(case when coalesce((payload->>'emergency')::boolean,false) then 'EMERGENCY' else 'NORMAL' end) then raise exception 'IDEMPOTENCY_CONFLICT: Submission key belongs to another request.'; end if;
 return existing.id; end if;
 perform public.throttle('submit',10);
 select * into settings from public.institution_settings;
 start_time:=(payload->>'starts_at')::timestamptz; return_time:=(payload->>'expected_return_at')::timestamptz;
 kind:=payload->>'leave_type'; emergency:=coalesce((payload->>'emergency')::boolean,false);
 if start_time is null or return_time is null or start_time<now()-interval '5 minutes' or return_time<=start_time then raise exception 'INVALID_TIME: Choose a future departure and a later return.'; end if;
 if return_time-start_time>make_interval(days=>settings.max_days) then raise exception 'DURATION_EXCEEDED: Leave exceeds the configured duration limit.'; end if;
 if kind='HOSTEL_LEAVE' and student.residency_type<>'HOSTELLER' then raise exception 'POLICY_VIOLATION: Hostel leave requires a verified hostel assignment.'; end if;
 if settings.emergency_contact_required and length(coalesce(payload->>'emergency_contact',''))<8 then raise exception 'CONTACT_REQUIRED: An emergency contact is required.'; end if;
 if exists(select 1 from jsonb_array_elements_text(settings.blocked_dates) d where d::date between (start_time at time zone settings.timezone)::date and (return_time at time zone settings.timezone)::date) then raise exception 'RESTRICTED_DATE: This period includes a restricted date. Contact the campus office.'; end if;
 if not exists(select 1 from public.leave_categories where id=(payload->>'category_id')::uuid and active) then raise exception 'INVALID_CATEGORY: Choose an active category.'; end if;
 if exists(select 1 from public.gate_passes where student_id=auth.uid() and movement='OUTSIDE') then raise exception 'ALREADY_OUTSIDE: A verified return is required before a new request.'; end if;
 if exists(select 1 from public.leave_requests where student_id=auth.uid() and status in ('PENDING','APPROVED') and tstzrange(starts_at,expected_return_at,'[)') && tstzrange(start_time,return_time,'[)')) then raise exception 'OVERLAP: Another pending or approved request overlaps this period.'; end if;
 hours:=extract(epoch from return_time-start_time)/3600;
 select * into pol from public.workflow_policies where active and effective_from<=now() and public.policy_matches(conditions,student,kind,hours,emergency) order by priority asc,version desc,id limit 1;
 if not found then raise exception 'NO_POLICY: No active institutional policy matches this request.'; end if;
 insert into public.leave_requests(student_id,leave_type,category_id,reason,destination,starts_at,expected_return_at,emergency_contact,priority,policy_id,policy_version,policy_snapshot,idempotency_key)
 values(auth.uid(),kind,(payload->>'category_id')::uuid,payload->>'reason',payload->>'destination',start_time,return_time,payload->>'emergency_contact',case when emergency then 'EMERGENCY' else 'NORMAL' end,pol.id,pol.version,to_jsonb(pol),(payload->>'idempotency_key')::uuid) returning id into req;
 for st in select value from jsonb_array_elements(pol.stages) loop
 assignee:=public.resolve_approver((st->>'role')::public.app_role,student);
 insert into public.approval_steps(request_id,stage_number,approver_role,assigned_approver_id,status,activated_at) values(req,(st->>'stage')::integer,(st->>'role')::public.app_role,assignee,case when (st->>'stage')::integer=1 then 'PENDING' else 'WAITING' end,case when (st->>'stage')::integer=1 then now() end);
 if (st->>'stage')::integer=1 then perform public.notify(assignee,case when emergency then 'Emergency request needs attention' else 'New request assigned' end,'A student request is ready for your decision.',req); end if;
 end loop;
 perform public.log_event('REQUEST_SUBMITTED','REQUEST',req,null,jsonb_build_object('policy_id',pol.id,'version',pol.version,'priority',case when emergency then 'EMERGENCY' else 'NORMAL' end));
 perform public.notify(auth.uid(),'Application submitted','Your request has been routed to the assigned approvers.',req);
 return req; end
$$;

create function public.decide_approval(step uuid, decision text, remarks text default '') returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
 declare s public.approval_steps; r public.leave_requests; p public.profiles; next_stage integer; a record; pass uuid;
 begin
 select * into s from public.approval_steps where id=step;
 select * into r from public.leave_requests where id=s.request_id for update;
 select * into s from public.approval_steps where id=step for update;
 select * into p from public.profiles where id=r.student_id;
 if s.id is null or s.assigned_approver_id<>auth.uid() or not public.in_scope(s.approver_role,auth.uid(),p.hostel_id,p.department_id) then raise exception 'FORBIDDEN: This step is not assigned to your active scope.'; end if;
 if decision not in ('APPROVED','REJECTED') or length(remarks)>2000 or (decision='REJECTED' and length(trim(remarks))<3) then raise exception 'INVALID_DECISION: Rejections require a reason.'; end if;
 if s.status=decision then return r.id; end if;
 if s.status<>'PENDING' or r.status<>'PENDING' then raise exception 'NOT_ACTIONABLE: This approval step is no longer active.'; end if;
 update public.approval_steps set status=decision,decision_remarks=remarks,decided_at=now() where id=step;
 insert into public.approval_decisions(step_id,actor_id,decision,remarks) values(step,auth.uid(),decision,remarks);
 if decision='REJECTED' then
 update public.leave_requests set status='REJECTED',finalized_at=now(),updated_at=now() where id=r.id;
 update public.approval_steps set status='CANCELLED' where request_id=r.id and status in ('PENDING','WAITING');
 perform public.notify(r.student_id,'Application rejected',remarks,r.id);
 else
 if not exists(select 1 from public.approval_steps where request_id=r.id and stage_number=s.stage_number and status<>'APPROVED') then
 select min(stage_number) into next_stage from public.approval_steps where request_id=r.id and status='WAITING';
 if next_stage is not null then
 update public.approval_steps set status='PENDING',activated_at=now() where request_id=r.id and stage_number=next_stage;
 for a in select assigned_approver_id from public.approval_steps where request_id=r.id and stage_number=next_stage loop perform public.notify(a.assigned_approver_id,'Approval ready','The previous approval stage is complete.',r.id); end loop;
 else
 if exists(select 1 from public.approval_steps where request_id=r.id and status<>'APPROVED') then raise exception 'WORKFLOW_INCOMPLETE: Mandatory approvals are incomplete.'; end if;
 update public.leave_requests set status='APPROVED',finalized_at=now(),updated_at=now() where id=r.id;
 insert into public.gate_passes(request_id,student_id,valid_from,valid_until) values(r.id,r.student_id,r.starts_at,r.expected_return_at) returning id into pass;
 perform public.log_event('PASS_ISSUED','PASS',pass);
 perform public.notify(r.student_id,'Your gatepass is ready','All required approvals are complete. Open Digital gatepasses to generate a QR credential.',r.id);
 end if; end if;
 perform public.notify(r.student_id,'Approval progress','An assigned approver has approved your request.',r.id);
 end if;
 update public.leave_requests set updated_at=now() where id=r.id;
 perform public.log_event(decision,'APPROVAL',step,jsonb_build_object('status',s.status),jsonb_build_object('status',decision));
 return r.id; end
$$;

create function public.withdraw_request(request uuid) returns void language plpgsql security definer set search_path=public,pg_temp as $$
 declare r public.leave_requests; begin
 select * into r from public.leave_requests where id=request for update;
 if not public.has_role('STUDENT') or r.student_id<>auth.uid() then raise exception 'FORBIDDEN: This request does not belong to you.'; end if;
 if r.status<>'PENDING' then raise exception 'NOT_ACTIONABLE: Only pending requests can be withdrawn.'; end if;
 update public.leave_requests set status='WITHDRAWN',updated_at=now(),finalized_at=now() where id=request;
 update public.approval_steps set status='CANCELLED' where request_id=request and status in ('PENDING','WAITING');
 perform public.log_event('WITHDRAWN','REQUEST',request); end
$$;

create function public.issue_qr(pass uuid) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
 declare p public.gate_passes; secret text; expiry timestamptz; seconds integer; begin
 select * into p from public.gate_passes where id=pass for update;
 if not public.has_role('STUDENT') or p.student_id<>auth.uid() or p.id is null then raise exception 'FORBIDDEN: This pass does not belong to you.'; end if;
 perform public.throttle('qr',20);
 if p.movement='RETURNED' or (p.pass_status='REVOKED' and p.movement<>'OUTSIDE') or (p.valid_until<now() and p.movement<>'OUTSIDE') then raise exception 'INVALID_PASS: This pass cannot authorize a new exit.'; end if;
 select token_seconds into seconds from public.institution_settings;
 secret:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''); expiry:=now()+make_interval(secs=>seconds);
 -- One currently valid credential per pass. A refresh invalidates the previous display.
 update public.gate_qr_tokens set expires_at=least(expires_at,now()) where pass_id=pass and consumed_at is null;
 insert into public.gate_qr_tokens(pass_id,token_hash,expires_at) values(pass,encode(sha256(convert_to(secret,'UTF8')),'hex'),expiry);
 return jsonb_build_object('token',secret,'expires_at',expiry); end
$$;

create function public.verify_gate(credential text) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
 declare t public.gate_qr_tokens; p public.gate_passes; student public.profiles; r public.leave_requests; category text; begin
 if not public.has_role('GUARD') then raise exception 'FORBIDDEN: Active security guard access is required.'; end if;
 select * into t from public.gate_qr_tokens where token_hash=encode(sha256(convert_to(credential,'UTF8')),'hex');
 if t.id is null or t.consumed_at is not null or t.expires_at<=now() then raise exception 'INVALID_TOKEN: Credential is unknown, expired or already consumed. Ask for a fresh QR.'; end if;
 select * into p from public.gate_passes where id=t.pass_id;
 select * into student from public.profiles where id=p.student_id;
 select * into r from public.leave_requests where id=p.request_id;
 select name into category from public.leave_categories where id=r.category_id;
 if student.account_status<>'ACTIVE' and p.movement<>'OUTSIDE' then raise exception 'DISABLED_ACCOUNT: Contact campus administration.'; end if;
 if p.movement='RETURNED' or (p.movement<>'OUTSIDE' and (r.status<>'APPROVED' or p.pass_status<>'ISSUED' or now()<p.valid_from or now()>p.valid_until)) then raise exception 'INVALID_PASS: This pass is revoked, completed or outside its exit window.'; end if;
 return jsonb_build_object('pass_id',p.id,'student_name',student.full_name,'roll_number',student.roll_number,'photo_url',student.photo_url,'category',category,'movement',p.movement,'pass_status',p.pass_status,'valid_from',p.valid_from,'valid_until',p.valid_until,'token_expires_at',t.expires_at,'late',p.movement='OUTSIDE' and now()>p.valid_until,'action',case when p.movement='OUTSIDE' then 'RETURN' else 'EXIT' end);
 end
$$;

create function public.confirm_gate(credential text, gate uuid, direction text, command uuid) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
 declare t public.gate_qr_tokens; p public.gate_passes; event public.gate_events; checked jsonb; begin
 if not public.has_role('GUARD') or not public.in_scope('GUARD',auth.uid(),null,null,gate) or not exists(select 1 from public.campus_gates where id=gate and active) then raise exception 'FORBIDDEN: You are not authorized at this active gate.'; end if;
 select * into event from public.gate_events where guard_id=auth.uid() and command_id=command;
 if found then
 if event.direction<>direction or event.gate_id<>gate or not exists(select 1 from public.gate_qr_tokens where id=event.token_id and token_hash=encode(sha256(convert_to(credential,'UTF8')),'hex')) then raise exception 'IDEMPOTENCY_CONFLICT: This command was used for another movement.'; end if;
 return to_jsonb(event)-'token_id'; end if;
 select * into t from public.gate_qr_tokens where token_hash=encode(sha256(convert_to(credential,'UTF8')),'hex');
 if t.id is null then raise exception 'INVALID_TOKEN: Ask for a fresh QR.'; end if;
 -- Serialize by student, then pass, then token. Two passes cannot exit simultaneously.
 perform 1 from public.profiles where id=(select student_id from public.gate_passes where id=t.pass_id) for update;
 select * into p from public.gate_passes where id=t.pass_id for update;
 select * into event from public.gate_events where guard_id=auth.uid() and command_id=command;
 if found then
 if event.direction<>direction or event.gate_id<>gate or event.token_id<>t.id then raise exception 'IDEMPOTENCY_CONFLICT: Command mismatch.'; end if;
 return to_jsonb(event)-'token_id'; end if;
 perform 1 from public.gate_qr_tokens where id=t.id for update;
 checked:=public.verify_gate(credential);
 if checked->>'action'<>direction then raise exception 'INVALID_TRANSITION: This movement is not allowed.'; end if;
 if direction='EXIT' and exists(select 1 from public.gate_passes where student_id=p.student_id and movement='OUTSIDE') then raise exception 'ALREADY_OUTSIDE: A verified active exit already exists.'; end if;
 update public.gate_qr_tokens set consumed_at=now() where id=t.id;
 update public.gate_passes set movement=case when direction='EXIT' then 'OUTSIDE' else 'RETURNED' end, pass_status=case when direction='EXIT' then 'ACTIVE' else 'COMPLETED' end,completed_at=case when direction='RETURN' then now() end where id=p.id;
 insert into public.gate_events(pass_id,student_id,guard_id,gate_id,direction,late,token_id,command_id) values(p.id,p.student_id,auth.uid(),gate,direction,direction='RETURN' and now()>p.valid_until,t.id,command) returning * into event;
 perform public.log_event('GATE_'||direction,'PASS',p.id,jsonb_build_object('movement',p.movement),jsonb_build_object('movement',case when direction='EXIT' then 'OUTSIDE' else 'RETURNED' end,'late',event.late));
 perform public.notify(p.student_id,case when direction='EXIT' then 'Exit recorded' else 'Welcome back' end,'Security has confirmed your campus movement.',p.request_id);
 return to_jsonb(event)-'token_id'; end
$$;
