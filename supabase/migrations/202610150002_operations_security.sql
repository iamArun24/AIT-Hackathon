create function public.request_extension(request uuid, return_at timestamptz, reason_text text) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
 declare r public.leave_requests; p public.profiles; pass public.gate_passes; approver uuid; result uuid; settings public.institution_settings; begin
 select * into p from public.profiles where id=auth.uid() for update;
 select * into r from public.leave_requests where id=request for update;
 if not public.has_role('STUDENT') or r.student_id<>auth.uid() then raise exception 'FORBIDDEN: Student ownership is required.'; end if;
 select * into pass from public.gate_passes where request_id=request for update;
 select * into settings from public.institution_settings;
 if r.status<>'APPROVED' or pass.movement='RETURNED' or pass.pass_status='REVOKED' then raise exception 'NOT_ACTIONABLE: Only an active approved request can be extended.'; end if;
 if return_at<=r.expected_return_at or return_at<=now() or return_at>r.starts_at+make_interval(days=>settings.max_days) then raise exception 'INVALID_TIME: Extension must be later than the current return and within the duration policy.'; end if;
 if exists(select 1 from jsonb_array_elements_text(settings.blocked_dates) d where d::date between (r.expected_return_at at time zone settings.timezone)::date and (return_at at time zone settings.timezone)::date) then raise exception 'RESTRICTED_DATE: Extension includes a restricted date.'; end if;
 if exists(select 1 from public.leave_requests where student_id=auth.uid() and id<>request and status in ('PENDING','APPROVED') and tstzrange(starts_at,expected_return_at,'[)') && tstzrange(r.starts_at,return_at,'[)')) then raise exception 'OVERLAP: Extension overlaps another request.'; end if;
 select s.assigned_approver_id into approver from public.approval_steps s join jsonb_array_elements(r.policy_snapshot->'stages') with ordinality st(value,position) on (st.value->>'stage')::integer=s.stage_number and st.value->>'role'=s.approver_role::text where s.request_id=request order by s.stage_number desc,st.position desc limit 1;
 if approver is null then raise exception 'MISSING_APPROVER: No final approver is assigned.'; end if;
 insert into public.leave_extensions(request_id,requested_return_at,reason,assigned_approver_id) values(request,return_at,reason_text,approver) returning id into result;
 perform public.notify(approver,'Extension requested','A student requests additional leave time.',request);
 perform public.log_event('EXTENSION_REQUESTED','EXTENSION',result,null,jsonb_build_object('return_at',return_at)); return result; end
$$;
create function public.decide_extension(extension uuid, decision text, remarks_text text default '') returns void language plpgsql security definer set search_path=public,pg_temp as $$
 declare e public.leave_extensions; r public.leave_requests; p public.profiles; pass public.gate_passes; role_needed public.app_role; settings public.institution_settings; begin
 select * into e from public.leave_extensions where id=extension;
 -- Same lock order as submit/gate; student lock prevents overlapping extension races.
 perform 1 from public.profiles where id=(select student_id from public.leave_requests where id=e.request_id) for update;
 select * into r from public.leave_requests where id=e.request_id for update;
 select * into e from public.leave_extensions where id=extension for update;
 select * into p from public.profiles where id=r.student_id;
 select s.approver_role into role_needed from public.approval_steps s join jsonb_array_elements(r.policy_snapshot->'stages') with ordinality st(value,position) on (st.value->>'stage')::integer=s.stage_number and st.value->>'role'=s.approver_role::text where s.request_id=r.id order by s.stage_number desc,st.position desc limit 1;
 if e.id is null or e.assigned_approver_id<>auth.uid() or not public.in_scope(role_needed,auth.uid(),p.hostel_id,p.department_id) then raise exception 'FORBIDDEN: Extension is not assigned to your active scope.'; end if;
 if decision not in ('APPROVED','REJECTED') or length(remarks_text)>2000 or (decision='REJECTED' and length(trim(remarks_text))<3) then raise exception 'INVALID_DECISION: A rejection requires remarks.'; end if;
 if e.status=decision then return; end if;
 if e.status<>'PENDING' then raise exception 'NOT_ACTIONABLE: Extension was already decided.'; end if;
 select * into pass from public.gate_passes where request_id=r.id for update;
 select * into settings from public.institution_settings;
 if decision='APPROVED' then
 if r.status<>'APPROVED' or pass.movement='RETURNED' or pass.pass_status='REVOKED' or e.requested_return_at<=now() or e.requested_return_at>r.starts_at+make_interval(days=>settings.max_days) then raise exception 'NOT_ACTIONABLE: The request is no longer eligible for extension.'; end if;
 if exists(select 1 from public.leave_requests where student_id=p.id and id<>r.id and status in ('PENDING','APPROVED') and tstzrange(starts_at,expected_return_at,'[)') && tstzrange(r.starts_at,e.requested_return_at,'[)')) then raise exception 'OVERLAP: Another request now overlaps the extension.'; end if;
 if exists(select 1 from jsonb_array_elements_text(settings.blocked_dates) d where d::date between (r.expected_return_at at time zone settings.timezone)::date and (e.requested_return_at at time zone settings.timezone)::date) then raise exception 'RESTRICTED_DATE: Extension includes a restricted date.'; end if;
 update public.leave_requests set expected_return_at=e.requested_return_at,updated_at=now() where id=r.id;
 update public.gate_passes set valid_until=e.requested_return_at where id=pass.id;
 update public.gate_qr_tokens set expires_at=least(expires_at,now()) where pass_id=pass.id and consumed_at is null;
 end if;
 update public.leave_extensions set status=decision,decided_by=auth.uid(),decided_at=now(),remarks=remarks_text where id=extension;
 perform public.notify(p.id,'Extension '||lower(decision),coalesce(nullif(remarks_text,''),'Your leave extension decision is available.'),r.id);
 perform public.log_event('EXTENSION_'||decision,'EXTENSION',extension,jsonb_build_object('return_at',r.expected_return_at),jsonb_build_object('requested_return_at',e.requested_return_at),remarks_text); end
$$;
create function public.mark_notification(notification uuid) returns void language plpgsql security definer set search_path=public,pg_temp as $$ begin
 if not public.actor_ok() then raise exception 'UNAUTHORIZED: Active account required.'; end if;
 update public.notifications set read_at=coalesce(read_at,now()) where id=notification and recipient_id=auth.uid(); end
$$;
create function public.update_profile(name_text text, phone_text text) returns void language plpgsql security definer set search_path=public,pg_temp as $$ begin
 if not public.actor_ok() then raise exception 'UNAUTHORIZED: Active account required.'; end if;
 if length(trim(name_text)) not between 2 and 100 or length(phone_text)>30 then raise exception 'INVALID_PROFILE: Check name and phone.'; end if;
 update public.profiles set full_name=trim(name_text),phone=phone_text,updated_at=now() where id=auth.uid();
 perform public.log_event('PROFILE_UPDATED','PROFILE',auth.uid()); end
$$;

create function public.validate_policy(conditions jsonb, stages jsonb) returns void language plpgsql set search_path=public,pg_temp as $$
 declare st jsonb; last_stage integer; distinct_stages integer; begin
 if jsonb_typeof(conditions)<>'object' or jsonb_typeof(stages)<>'array' or jsonb_array_length(stages) not between 1 and 10 then raise exception 'INVALID_POLICY: Conditions and 1–10 stages are required.'; end if;
 if exists(select 1 from jsonb_object_keys(conditions) k where k not in ('leave_type','residency_type','department_id','hostel_id','min_hours','max_hours','emergency')) then raise exception 'INVALID_POLICY: Unsupported condition key.'; end if;
 if (conditions ? 'leave_type' and conditions->>'leave_type' not in ('HOSTEL_LEAVE','ACADEMIC_OUTPASS')) or (conditions ? 'residency_type' and conditions->>'residency_type' not in ('HOSTELLER','DAY_SCHOLAR')) then raise exception 'INVALID_POLICY: Unsupported condition value.'; end if;
 if conditions ? 'department_id' and not exists(select 1 from public.departments where id=(conditions->>'department_id')::uuid) then raise exception 'INVALID_POLICY: Department does not exist.'; end if;
 if conditions ? 'hostel_id' and not exists(select 1 from public.hostels where id=(conditions->>'hostel_id')::uuid) then raise exception 'INVALID_POLICY: Hostel does not exist.'; end if;
 if conditions ? 'emergency' and jsonb_typeof(conditions->'emergency')<>'boolean' then raise exception 'INVALID_POLICY: Emergency must be boolean.'; end if;
 if conditions ? 'min_hours' and ((conditions->>'min_hours')::numeric<0 or jsonb_typeof(conditions->'min_hours')<>'number') then raise exception 'INVALID_POLICY: Invalid minimum duration.'; end if;
 if conditions ? 'max_hours' and ((conditions->>'max_hours')::numeric<=0 or jsonb_typeof(conditions->'max_hours')<>'number') then raise exception 'INVALID_POLICY: Invalid maximum duration.'; end if;
 if conditions ? 'min_hours' and conditions ? 'max_hours' and (conditions->>'min_hours')::numeric>(conditions->>'max_hours')::numeric then raise exception 'INVALID_POLICY: Duration range is inverted.'; end if;
 for st in select value from jsonb_array_elements(stages) loop
 if jsonb_typeof(st)<>'object' or st->>'role' not in ('FACULTY','WARDEN') or not st ? 'role' or not st ? 'stage' or (st->>'stage')::integer not between 1 and 10 then raise exception 'INVALID_POLICY: Stages require faculty/warden roles and positive stage numbers.'; end if;
 end loop;
 select max((value->>'stage')::integer),count(distinct (value->>'stage')::integer) into last_stage,distinct_stages from jsonb_array_elements(stages);
 if last_stage<>distinct_stages then raise exception 'INVALID_POLICY: Stages must start at 1 and have no gaps.'; end if;
 if exists(select 1 from jsonb_array_elements(stages) group by value->>'stage',value->>'role' having count(*)>1) then raise exception 'INVALID_POLICY: Duplicate role within a parallel stage.'; end if;
 end
$$;
create function public.admin_policy(payload jsonb) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
 declare result uuid; next_version integer; begin
 if not public.is_admin() then raise exception 'FORBIDDEN: Institution administrator required.'; end if;
 perform pg_advisory_xact_lock(hashtext('campusflow_policy_versions'));
 perform public.validate_policy(payload->'conditions',payload->'stages');
 if length(trim(payload->>'name')) not between 3 and 100 then raise exception 'INVALID_POLICY: Policy name is required.'; end if;
 select coalesce(max(version),0)+1 into next_version from public.workflow_policies where name=payload->>'name';
 update public.workflow_policies set active=false where name=payload->>'name' and active;
 insert into public.workflow_policies(name,version,priority,conditions,stages,active,created_by) values(trim(payload->>'name'),next_version,(payload->>'priority')::integer,payload->'conditions',payload->'stages',coalesce((payload->>'active')::boolean,true),auth.uid()) returning id into result;
 perform public.log_event('POLICY_VERSION_CREATED','POLICY',result,null,jsonb_build_object('name',payload->>'name','version',next_version)); return result; end
$$;
create function public.admin_manage(operation text, payload jsonb) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
 declare result uuid; role_value public.app_role; scope text; scope_id uuid; prior jsonb; rec public.profiles; role_row public.user_roles; begin
 if not public.is_admin() then raise exception 'FORBIDDEN: Institution administrator required.'; end if;
 case operation
 when 'department' then insert into public.departments(name) values(payload->>'name') returning id into result;
 when 'hostel' then insert into public.hostels(name) values(payload->>'name') returning id into result;
 when 'gate' then insert into public.campus_gates(name) values(payload->>'name') returning id into result;
 when 'category' then insert into public.leave_categories(name,sensitive) values(payload->>'name',coalesce((payload->>'sensitive')::boolean,false)) returning id into result;
 when 'room' then insert into public.rooms(name,hostel_id) values(payload->>'name',(payload->>'hostel_id')::uuid) returning id into result;
 when 'role' then
 perform pg_advisory_xact_lock(hashtext('campusflow_role_admin'));
 role_value:=(payload->>'role')::public.app_role; scope:=coalesce(payload->>'scope_type','INSTITUTION'); scope_id:=nullif(payload->>'scope_id','')::uuid;
 if role_value='ADMIN' and scope<>'INSTITUTION' then raise exception 'INVALID_SCOPE: Admin requires institution scope.'; end if;
 if scope='HOSTEL' and not exists(select 1 from public.hostels where id=scope_id) or scope='DEPARTMENT' and not exists(select 1 from public.departments where id=scope_id) or scope='GATE' and not exists(select 1 from public.campus_gates where id=scope_id) then raise exception 'INVALID_SCOPE: Scope does not exist.'; end if;
 insert into public.user_roles(user_id,role,scope_type,scope_id,active) values((payload->>'user_id')::uuid,role_value,scope,scope_id,true) on conflict(user_id,role,scope_type,scope_id) do update set active=true returning id into result;
 when 'disable_role' then
 perform pg_advisory_xact_lock(hashtext('campusflow_role_admin'));
 result:=(payload->>'id')::uuid;
 select * into role_row from public.user_roles where id=result for update;
 if role_row.role='ADMIN' and (select count(*) from public.user_roles r join public.profiles p on p.id=r.user_id where role='ADMIN' and r.active and p.account_status='ACTIVE')<=1 then raise exception 'LAST_ADMIN: The final active administrator cannot be removed.'; end if;
 update public.user_roles set active=false where id=result;
 when 'assignment' then
 role_value:=(payload->>'role')::public.app_role;
 if not exists(select 1 from public.user_roles r join public.profiles p on p.id=r.user_id where r.user_id=(payload->>'approver_id')::uuid and r.role=role_value and r.active and p.account_status='ACTIVE') then raise exception 'INVALID_ROLE: Approver requires an active matching role.'; end if;
 insert into public.approver_assignments(approver_id,role,student_id,hostel_id,department_id) values((payload->>'approver_id')::uuid,role_value,nullif(payload->>'student_id','')::uuid,nullif(payload->>'hostel_id','')::uuid,nullif(payload->>'department_id','')::uuid) returning id into result;
 when 'disable_assignment' then result:=(payload->>'id')::uuid; update public.approver_assignments set active=false where id=result;
 when 'profile' then
 result:=(payload->>'id')::uuid;
 select * into rec from public.profiles where id=result for update;
 if not found then raise exception 'NOT_FOUND: Profile does not exist.'; end if;
 if payload->>'account_status'='DISABLED' and exists(select 1 from public.user_roles where user_id=result and role='ADMIN' and active) then raise exception 'ADMIN_ACCOUNT: Remove administrative privileges before disabling this account.'; end if;
 if nullif(payload->>'room_id','') is not null and not exists(select 1 from public.rooms where id=(payload->>'room_id')::uuid and hostel_id=(payload->>'hostel_id')::uuid) then raise exception 'INVALID_ROOM: Room does not belong to this hostel.'; end if;
 prior:=jsonb_build_object('hostel_id',rec.hostel_id,'department_id',rec.department_id,'account_status',rec.account_status);
 update public.profiles set hostel_id=nullif(payload->>'hostel_id','')::uuid,department_id=nullif(payload->>'department_id','')::uuid,room_id=nullif(payload->>'room_id','')::uuid,residency_type=payload->>'residency_type',account_status=payload->>'account_status',updated_at=now() where id=result;
 when 'toggle_policy' then
 perform pg_advisory_xact_lock(hashtext('campusflow_policy_versions'));
 result:=(payload->>'id')::uuid;
 if (payload->>'active')::boolean then update public.workflow_policies set active=false where name=(select name from public.workflow_policies where id=result) and id<>result; end if;
 update public.workflow_policies set active=(payload->>'active')::boolean where id=result;
 when 'toggle_gate' then result:=(payload->>'id')::uuid; update public.campus_gates set active=(payload->>'active')::boolean where id=result;
 when 'toggle_category' then result:=(payload->>'id')::uuid; update public.leave_categories set active=(payload->>'active')::boolean where id=result;
 else raise exception 'INVALID_OPERATION: Unsupported administrative operation.';
 end case;
 perform public.log_event('ADMIN_'||upper(operation),'CONFIG',result,prior,payload); return result; end
$$;
create function public.admin_settings(payload jsonb) returns void language plpgsql security definer set search_path=public,pg_temp as $$
 declare previous jsonb; begin
 if not public.is_admin() then raise exception 'FORBIDDEN: Institution administrator required.'; end if;
 if not exists(select 1 from pg_timezone_names where name=payload->>'timezone') or jsonb_typeof(payload->'blocked_dates')<>'array' then raise exception 'INVALID_SETTINGS: Valid timezone and date array required.'; end if;
 perform value::date from jsonb_array_elements_text(payload->'blocked_dates');
 select to_jsonb(s) into previous from public.institution_settings s;
 update public.institution_settings set timezone=payload->>'timezone',max_days=(payload->>'max_days')::integer,token_seconds=(payload->>'token_seconds')::integer,emergency_contact_required=(payload->>'emergency_contact_required')::boolean,blocked_dates=payload->'blocked_dates',timetable_source=nullif(payload->>'timetable_source',''),reminder_minutes=(payload->>'reminder_minutes')::integer;
 perform public.log_event('SETTINGS_UPDATED','SETTINGS',null,previous,payload); end
$$;
create function public.revoke_pass(pass uuid, reason_text text) returns void language plpgsql security definer set search_path=public,pg_temp as $$
 declare p public.gate_passes; begin
 if not public.is_admin() or length(trim(reason_text))<5 then raise exception 'FORBIDDEN: Administrator and a documented reason required.'; end if;
 select * into p from public.gate_passes where id=pass for update;
 if p.id is null or p.movement='RETURNED' then raise exception 'NOT_ACTIONABLE: Completed or unknown pass.'; end if;
 update public.gate_passes set pass_status='REVOKED',revoked_at=now() where id=pass;
 if p.movement='NOT_EXITED' then update public.gate_qr_tokens set expires_at=least(expires_at,now()) where pass_id=pass; end if;
 perform public.log_event('PASS_REVOKED','PASS',pass,jsonb_build_object('status',p.pass_status),jsonb_build_object('status','REVOKED'),reason_text);
 perform public.notify(p.student_id,'Gatepass revoked','Campus administration has revoked this authorization. Contact the office for details.',p.request_id); end
$$;
create function public.rate_gate() returns void language plpgsql security definer set search_path=public,pg_temp as $$ begin
 if not public.has_role('GUARD') then raise exception 'FORBIDDEN: Guard access is required.'; end if;
 perform public.throttle('gate',60); end
$$;
-- Also performed by verify_gate so direct PostgREST requests cannot bypass throttling.
create function public.guard_verify_limited(credential text) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
 declare result jsonb; begin
 perform public.rate_gate();
 begin result:=public.verify_gate(credential); exception when others then return jsonb_build_object('error',SQLERRM); end;
 return result; end
$$;
create function public.send_return_reminders() returns integer language plpgsql security definer set search_path=public,pg_temp as $$
 declare n integer; begin
 insert into public.notifications(recipient_id,title,message,related_entity_id,notification_type,dedupe_key)
 select p.student_id,case when p.valid_until<now() then 'Return overdue' else 'Return deadline approaching' end,'Your verified campus exit is still active. Contact the hostel office if you need an extension.',p.request_id,'RETURN_REMINDER',p.id::text||case when p.valid_until<now() then ':overdue:' else ':due:' end||p.valid_until::text
 from public.gate_passes p cross join public.institution_settings s where p.movement='OUTSIDE' and p.valid_until<=now()+make_interval(mins=>s.reminder_minutes) on conflict(dedupe_key) do nothing;
 get diagnostics n=row_count;
 insert into public.notifications(recipient_id,title,message,related_entity_id,notification_type,dedupe_key)
 select distinct r.user_id,'Overdue return needs attention','A student with a verified exit is past the expected return time.',p.request_id,'ESCALATION',p.id::text||':warden:'||r.user_id::text||':'||p.valid_until::text
 from public.gate_passes p join public.profiles student on student.id=p.student_id cross join public.user_roles r
 where p.movement='OUTSIDE' and p.valid_until<now() and r.role='WARDEN' and r.active and public.in_scope('WARDEN',r.user_id,student.hostel_id,null) on conflict(dedupe_key) do nothing;
 return n; end
$$;

-- RLS: no direct insert/update/delete grants, even for administrators. RPCs own mutations.
do $$ declare t text; begin
 foreach t in array array['departments','hostels','rooms','campus_gates','profiles','user_roles','approver_assignments','leave_categories','workflow_policies','institution_settings','leave_requests','approval_steps','approval_decisions','gate_passes','gate_qr_tokens','gate_events','leave_extensions','notifications','audit_logs','rate_limits'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from anon, authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 end loop; end $$;
create policy profiles_read on public.profiles for select to authenticated using(public.can_read_profile(id));
create policy roles_read on public.user_roles for select to authenticated using(public.actor_ok() and (user_id=auth.uid() or public.is_admin()));
create policy assignments_read on public.approver_assignments for select to authenticated using(public.actor_ok() and (public.is_admin() or approver_id=auth.uid() or student_id=auth.uid()));
create policy request_read on public.leave_requests for select to authenticated using(public.can_read_request(id));
create policy steps_read on public.approval_steps for select to authenticated using(public.can_read_request(request_id));
create policy decisions_read on public.approval_decisions for select to authenticated using(exists(select 1 from public.approval_steps s where s.id=step_id and public.can_read_request(s.request_id)));
create policy pass_read on public.gate_passes for select to authenticated using(public.can_read_request(request_id));
create policy extension_read on public.leave_extensions for select to authenticated using(public.can_read_request(request_id));
create policy events_read on public.gate_events for select to authenticated using(public.actor_ok() and (public.is_admin() or student_id=auth.uid() or (public.has_role('GUARD') and public.in_scope('GUARD',auth.uid(),null,null,gate_id)) or public.can_read_profile(student_id)));
create policy notification_read on public.notifications for select to authenticated using(public.actor_ok() and recipient_id=auth.uid());
create policy audit_read on public.audit_logs for select to authenticated using(public.is_admin());
do $$ declare t text; begin
 foreach t in array array['departments','hostels','rooms','campus_gates','leave_categories','workflow_policies','institution_settings'] loop
 execute format('create policy reference_read on public.%I for select to authenticated using (public.actor_ok())',t); end loop; end $$;
-- Deny direct token and limiter reads; there are deliberately no policies on those tables.
revoke all on all functions in schema public from public,anon,authenticated;
grant execute on function public.has_role(public.app_role),public.actor_ok(),public.in_scope(public.app_role,uuid,uuid,uuid,uuid),public.is_admin(),public.can_read_request(uuid),public.can_read_profile(uuid) to authenticated;
grant execute on function public.submit_request(jsonb),public.decide_approval(uuid,text,text),public.withdraw_request(uuid),public.issue_qr(uuid),public.guard_verify_limited(text),public.confirm_gate(text,uuid,text,uuid),public.request_extension(uuid,timestamptz,text),public.decide_extension(uuid,text,text),public.mark_notification(uuid),public.update_profile(text,text),public.admin_policy(jsonb),public.admin_manage(text,jsonb),public.admin_settings(jsonb),public.revoke_pass(uuid,text) to authenticated;
grant execute on function public.send_return_reminders() to service_role;
grant all on all tables in schema public to service_role;
grant usage,select on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
-- Supabase Realtime is a refresh hint. Payload access remains subject to RLS.
do $$ begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then
 alter publication supabase_realtime add table public.leave_requests,public.approval_steps,public.notifications,public.gate_passes,public.gate_events;
 end if;
end $$;
