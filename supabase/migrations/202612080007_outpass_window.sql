-- Academic outpasses are valid for a single calendar day within institutional college hours
-- (default 07:00 to 22:00 in settings.timezone) and expire after single use or window end.
alter table public.institution_settings
  add column outpass_start_time time not null default '07:00',
  add column outpass_end_time time not null default '22:00',
  add constraint institution_settings_outpass_window check (outpass_end_time > outpass_start_time);

create or replace function public.admin_settings(payload jsonb) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  previous jsonb;
  start_t time;
  end_t time;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN: Institution administrator required.'; end if;
  if not exists(select 1 from pg_timezone_names where name=payload->>'timezone')
     or jsonb_typeof(payload->'blocked_dates')<>'array' then
    raise exception 'INVALID_SETTINGS: Valid timezone and date array required.';
  end if;
  perform value::date from jsonb_array_elements_text(payload->'blocked_dates');
  start_t := coalesce(nullif(payload->>'outpass_start_time','')::time, '07:00'::time);
  end_t := coalesce(nullif(payload->>'outpass_end_time','')::time, '22:00'::time);
  if end_t <= start_t then
    raise exception 'INVALID_SETTINGS: Outpass end time must be after start time.';
  end if;
  select to_jsonb(s) into previous from public.institution_settings s;
  update public.institution_settings
  set timezone = payload->>'timezone',
      max_days = (payload->>'max_days')::integer,
      token_seconds = (payload->>'token_seconds')::integer,
      emergency_contact_required = (payload->>'emergency_contact_required')::boolean,
      blocked_dates = payload->'blocked_dates',
      timetable_source = nullif(payload->>'timetable_source',''),
      reminder_minutes = (payload->>'reminder_minutes')::integer,
      outpass_start_time = start_t,
      outpass_end_time = end_t;
  perform public.log_event('SETTINGS_UPDATED','SETTINGS',null,previous,payload);
end
$$;

create or replace function public.submit_request(payload jsonb) returns uuid
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  student public.profiles;
  settings public.institution_settings;
  pol public.workflow_policies;
  req uuid;
  existing public.leave_requests;
  st jsonb;
  assignee uuid;
  start_time timestamptz;
  return_time timestamptz;
  local_start timestamp;
  local_end timestamp;
  hours numeric;
  emergency boolean;
  kind text;
begin
  if not public.has_role('STUDENT') then raise exception 'FORBIDDEN: Student access is required.'; end if;
  select * into student from public.profiles where id=auth.uid() for update;
  select * into existing from public.leave_requests where student_id=auth.uid() and idempotency_key=(payload->>'idempotency_key')::uuid;
  if found then
    if existing.leave_type<>payload->>'leave_type'
       or existing.category_id<>(payload->>'category_id')::uuid
       or existing.reason<>payload->>'reason'
       or existing.destination<>payload->>'destination'
       or existing.starts_at<>(payload->>'starts_at')::timestamptz
       or existing.expected_return_at<>(payload->>'expected_return_at')::timestamptz
       or (existing.emergency_contact is distinct from (payload->>'emergency_contact'))
       or existing.priority<>(case when coalesce((payload->>'emergency')::boolean,false) then 'EMERGENCY' else 'NORMAL' end) then
      raise exception 'IDEMPOTENCY_CONFLICT: Submission key belongs to another request.';
    end if;
    return existing.id;
  end if;
  perform public.throttle('submit',10);
  select * into settings from public.institution_settings;
  start_time := (payload->>'starts_at')::timestamptz;
  return_time := (payload->>'expected_return_at')::timestamptz;
  kind := payload->>'leave_type';
  emergency := coalesce((payload->>'emergency')::boolean,false);
  if start_time is null or return_time is null or start_time < now() - interval '5 minutes' or return_time <= start_time then
    raise exception 'INVALID_TIME: Choose a future departure and a later return.';
  end if;
  if return_time - start_time > make_interval(days => settings.max_days) then
    raise exception 'DURATION_EXCEEDED: Leave exceeds the configured duration limit.';
  end if;
  if kind = 'HOSTEL_LEAVE' and student.residency_type <> 'HOSTELLER' then
    raise exception 'POLICY_VIOLATION: Hostel leave requires a verified hostel assignment.';
  end if;
  if kind = 'ACADEMIC_OUTPASS' then
    local_start := start_time at time zone settings.timezone;
    local_end := return_time at time zone settings.timezone;
    if local_start::date <> local_end::date then
      raise exception 'INVALID_TIME: Academic outpass is valid for the same day only.';
    end if;
    if local_start::time < settings.outpass_start_time or local_end::time > settings.outpass_end_time then
      raise exception 'OUTPASS_HOURS: Academic outpass is permitted only between % and % (%).',
        to_char(settings.outpass_start_time, 'HH24:MI'),
        to_char(settings.outpass_end_time, 'HH24:MI'),
        settings.timezone;
    end if;
  end if;
  if settings.emergency_contact_required and length(trim(coalesce(payload->>'emergency_contact',''))) < 8 then
    raise exception 'CONTACT_REQUIRED: An emergency contact is required.';
  end if;
  if exists(
    select 1 from jsonb_array_elements_text(settings.blocked_dates) d
    where d::date between (start_time at time zone settings.timezone)::date and (return_time at time zone settings.timezone)::date
  ) then
    raise exception 'RESTRICTED_DATE: This period includes a restricted date. Contact the campus office.';
  end if;
  if not exists(select 1 from public.leave_categories where id=(payload->>'category_id')::uuid and active) then
    raise exception 'INVALID_CATEGORY: Choose an active category.';
  end if;
  if exists(select 1 from public.gate_passes where student_id=auth.uid() and movement='OUTSIDE') then
    raise exception 'ALREADY_OUTSIDE: A verified return is required before a new request.';
  end if;
  if exists(
    select 1 from public.leave_requests
    where student_id=auth.uid() and status in ('PENDING','APPROVED')
      and tstzrange(starts_at,expected_return_at,'[)') && tstzrange(start_time,return_time,'[)')
  ) then
    raise exception 'OVERLAP: Another pending or approved request overlaps this period.';
  end if;
  hours := extract(epoch from return_time - start_time) / 3600;
  select * into pol from public.workflow_policies
  where active and effective_from <= now() and public.policy_matches(conditions,student,kind,hours,emergency)
  order by priority asc, version desc, id limit 1;
  if not found then
    raise exception 'NO_POLICY: No active institutional policy matches this request.';
  end if;
  insert into public.leave_requests(
    student_id,leave_type,category_id,reason,destination,starts_at,expected_return_at,
    emergency_contact,priority,policy_id,policy_version,policy_snapshot,idempotency_key
  )
  values(
    auth.uid(),kind,(payload->>'category_id')::uuid,payload->>'reason',payload->>'destination',
    start_time,return_time,payload->>'emergency_contact',
    case when emergency then 'EMERGENCY' else 'NORMAL' end,
    pol.id,pol.version,to_jsonb(pol),(payload->>'idempotency_key')::uuid
  )
  returning id into req;
  for st in select value from jsonb_array_elements(pol.stages) loop
    assignee := public.resolve_approver((st->>'role')::public.app_role,student);
    insert into public.approval_steps(request_id,stage_number,approver_role,assigned_approver_id,status,activated_at)
    values(
      req,(st->>'stage')::integer,(st->>'role')::public.app_role,assignee,
      case when (st->>'stage')::integer=1 then 'PENDING' else 'WAITING' end,
      case when (st->>'stage')::integer=1 then now() end
    );
    if (st->>'stage')::integer = 1 then
      perform public.notify(
        assignee,
        case when emergency then 'Emergency request needs attention' else 'New request assigned' end,
        'A student request is ready for your decision.',
        req
      );
    end if;
  end loop;
  perform public.log_event(
    'REQUEST_SUBMITTED','REQUEST',req,null,
    jsonb_build_object('policy_id',pol.id,'version',pol.version,'priority',case when emergency then 'EMERGENCY' else 'NORMAL' end)
  );
  perform public.notify(auth.uid(),'Application submitted','Your request has been routed to the assigned approvers.',req);
  return req;
end
$$;

create or replace function public.request_extension(request uuid, return_at timestamptz, reason_text text) returns uuid
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  r public.leave_requests;
  p public.profiles;
  pass public.gate_passes;
  result uuid;
  settings public.institution_settings;
  pol public.workflow_policies;
  hours numeric;
  local_return timestamp;
begin
  if not public.has_role('STUDENT') then raise exception 'FORBIDDEN: Student ownership is required.'; end if;
  select * into p from public.profiles where id=auth.uid() for update;
  select * into r from public.leave_requests where id=request for update;
  if r.id is null or r.student_id<>auth.uid() then raise exception 'FORBIDDEN: Student ownership is required.'; end if;
  perform public.throttle('extension',10);
  select * into pass from public.gate_passes where request_id=request for update;
  select * into settings from public.institution_settings;
  if r.status<>'APPROVED' or pass.id is null or pass.movement='RETURNED' or pass.pass_status in ('REVOKED','COMPLETED') then
    raise exception 'NOT_ACTIONABLE: Only an active approved request can be extended.';
  end if;
  if pass.movement='NOT_EXITED' and pass.valid_until<now() then
    raise exception 'PASS_EXPIRED: This pass expired before any exit. Submit a new request instead.';
  end if;
  if exists(select 1 from public.leave_extensions where request_id=request and status='PENDING') then
    raise exception 'EXTENSION_PENDING: An extension for this request is already under review.';
  end if;
  if return_at is null or return_at<=r.expected_return_at or return_at<=now() or return_at>r.starts_at+make_interval(days=>settings.max_days) then
    raise exception 'INVALID_TIME: Extension must be later than the current return and within the duration policy.';
  end if;
  if r.leave_type = 'ACADEMIC_OUTPASS' then
    local_return := return_at at time zone settings.timezone;
    if local_return::date <> (r.starts_at at time zone settings.timezone)::date then
      raise exception 'INVALID_TIME: Academic outpass extensions must remain on the same day.';
    end if;
    if local_return::time > settings.outpass_end_time then
      raise exception 'OUTPASS_HOURS: Academic outpass cannot be extended past % (%).',
        to_char(settings.outpass_end_time, 'HH24:MI'),
        settings.timezone;
    end if;
  end if;
  if exists(
    select 1 from jsonb_array_elements_text(settings.blocked_dates) d
    where d::date between (r.expected_return_at at time zone settings.timezone)::date and (return_at at time zone settings.timezone)::date
  ) then
    raise exception 'RESTRICTED_DATE: Extension includes a restricted date.';
  end if;
  if exists(
    select 1 from public.leave_requests
    where student_id=auth.uid() and id<>request and status in ('PENDING','APPROVED')
      and tstzrange(starts_at,expected_return_at,'[)') && tstzrange(r.starts_at,return_at,'[)')
  ) then
    raise exception 'OVERLAP: Extension overlaps another request.';
  end if;
  hours := extract(epoch from return_at - r.starts_at) / 3600;
  pol := public.match_policy(p,r.leave_type,hours,r.priority='EMERGENCY');
  if pol.id is null then raise exception 'NO_POLICY: No active institutional policy covers the extended duration.'; end if;
  insert into public.leave_extensions(request_id,requested_return_at,reason,policy_id,policy_version,policy_snapshot,total_hours)
  values(request,return_at,reason_text,pol.id,pol.version,to_jsonb(pol),round(hours,2))
  returning id into result;
  perform public.open_extension_steps(result,pol,p,r.priority='EMERGENCY');
  update public.leave_requests set updated_at=now() where id=request;
  perform public.notify(auth.uid(),'Extension submitted','Your extension has been routed to the approvers required for the new total duration.',request);
  perform public.log_event('EXTENSION_REQUESTED','EXTENSION',result,null,jsonb_build_object('return_at',return_at,'policy_id',pol.id,'version',pol.version,'total_hours',round(hours,2)));
  return result;
end
$$;

create or replace function public.decide_extension(extension uuid, decision text, remarks_text text default '') returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  e public.leave_extensions;
  r public.leave_requests;
  p public.profiles;
  pass public.gate_passes;
  s public.extension_steps;
  settings public.institution_settings;
  next_stage integer;
  a record;
  local_return timestamp;
begin
  select * into e from public.leave_extensions where id=extension;
  if e.id is null then raise exception 'FORBIDDEN: Extension is not assigned to your active scope.'; end if;
  perform 1 from public.profiles where id=(select student_id from public.leave_requests where id=e.request_id) for update;
  select * into r from public.leave_requests where id=e.request_id for update;
  select * into e from public.leave_extensions where id=extension for update;
  select * into p from public.profiles where id=r.student_id;
  if decision not in ('APPROVED','REJECTED') or length(coalesce(remarks_text,''))>2000 or (decision='REJECTED' and length(trim(coalesce(remarks_text,'')))<3) then
    raise exception 'INVALID_DECISION: A rejection requires remarks.';
  end if;
  select * into s from public.extension_steps where extension_id=e.id and assigned_approver_id=auth.uid() and status='PENDING' order by stage_number limit 1 for update;
  if s.id is null then
    if exists(select 1 from public.extension_steps where extension_id=e.id and assigned_approver_id=auth.uid() and status=decision) then return; end if;
    if exists(select 1 from public.extension_steps where extension_id=e.id and assigned_approver_id=auth.uid() and status='WAITING') then raise exception 'NOT_ACTIONABLE: An earlier extension stage must finish first.'; end if;
    if exists(select 1 from public.extension_steps where extension_id=e.id and assigned_approver_id=auth.uid()) then raise exception 'NOT_ACTIONABLE: Extension was already decided.'; end if;
    raise exception 'FORBIDDEN: Extension is not assigned to your active scope.';
  end if;
  if not public.in_scope(s.approver_role,auth.uid(),p.hostel_id,p.department_id) then raise exception 'FORBIDDEN: Extension is not assigned to your active scope.'; end if;
  if e.status<>'PENDING' then raise exception 'NOT_ACTIONABLE: Extension was already decided.'; end if;
  update public.extension_steps set status=decision,decision_remarks=remarks_text,decided_at=now() where id=s.id;
  if decision='REJECTED' then
    update public.extension_steps set status='CANCELLED' where extension_id=e.id and status in ('PENDING','WAITING');
    update public.leave_extensions set status='REJECTED',decided_by=auth.uid(),decided_at=now(),remarks=remarks_text where id=e.id;
    perform public.notify(p.id,'Extension rejected',coalesce(nullif(remarks_text,''),'Your leave extension was not approved.'),r.id);
  elsif not exists(select 1 from public.extension_steps where extension_id=e.id and stage_number=s.stage_number and status<>'APPROVED') then
    select min(stage_number) into next_stage from public.extension_steps where extension_id=e.id and status='WAITING';
    if next_stage is not null then
      update public.extension_steps set status='PENDING',activated_at=now() where extension_id=e.id and stage_number=next_stage;
      for a in select assigned_approver_id from public.extension_steps where extension_id=e.id and stage_number=next_stage loop
        perform public.notify(a.assigned_approver_id,'Extension review ready','The previous extension stage is complete.',r.id);
      end loop;
      perform public.notify(p.id,'Extension progress','An approver agreed to your extension. Further approval is still required.',r.id);
    else
      if exists(select 1 from public.extension_steps where extension_id=e.id and status<>'APPROVED') then
        raise exception 'WORKFLOW_INCOMPLETE: Mandatory extension approvals are incomplete.';
      end if;
      select * into pass from public.gate_passes where request_id=r.id for update;
      select * into settings from public.institution_settings;
      if r.status<>'APPROVED' or pass.id is null or pass.movement='RETURNED' or pass.pass_status in ('REVOKED','COMPLETED') or e.requested_return_at<=now() or e.requested_return_at>r.starts_at+make_interval(days=>settings.max_days) then
        raise exception 'NOT_ACTIONABLE: The request is no longer eligible for extension.';
      end if;
      if r.leave_type = 'ACADEMIC_OUTPASS' then
        local_return := e.requested_return_at at time zone settings.timezone;
        if local_return::date <> (r.starts_at at time zone settings.timezone)::date or local_return::time > settings.outpass_end_time then
          raise exception 'OUTPASS_HOURS: Academic outpass cannot be extended past % on the same day.',
            to_char(settings.outpass_end_time, 'HH24:MI');
        end if;
      end if;
      if exists(
        select 1 from public.leave_requests
        where student_id=p.id and id<>r.id and status in ('PENDING','APPROVED')
          and tstzrange(starts_at,expected_return_at,'[)') && tstzrange(r.starts_at,e.requested_return_at,'[)')
      ) then
        raise exception 'OVERLAP: Another request now overlaps the extension.';
      end if;
      if exists(
        select 1 from jsonb_array_elements_text(settings.blocked_dates) d
        where d::date between (r.expected_return_at at time zone settings.timezone)::date and (e.requested_return_at at time zone settings.timezone)::date
      ) then
        raise exception 'RESTRICTED_DATE: Extension includes a restricted date.';
      end if;
      update public.leave_requests set expected_return_at=e.requested_return_at,updated_at=now() where id=r.id;
      update public.gate_passes set valid_until=e.requested_return_at where id=pass.id;
      update public.gate_qr_tokens set expires_at=least(expires_at,now()) where pass_id=pass.id and consumed_at is null;
      update public.leave_extensions set status='APPROVED',decided_by=auth.uid(),decided_at=now(),remarks=remarks_text where id=e.id;
      perform public.notify(p.id,'Extension approved','Every required approver agreed. Your expected return has been updated.',r.id);
      perform public.log_event('EXTENSION_APPROVED','EXTENSION',e.id,jsonb_build_object('return_at',r.expected_return_at),jsonb_build_object('return_at',e.requested_return_at),remarks_text);
    end if;
  end if;
  update public.leave_requests set updated_at=now() where id=r.id;
  perform public.log_event('EXTENSION_STEP_'||decision,'EXTENSION',e.id,jsonb_build_object('stage',s.stage_number,'role',s.approver_role),jsonb_build_object('status',decision),remarks_text);
end
$$;
