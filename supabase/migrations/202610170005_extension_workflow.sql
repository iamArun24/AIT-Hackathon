-- Extensions are re-evaluated against the policy matching the proposed TOTAL duration.
-- Each extension carries its own policy snapshot and approval steps; the request keeps the
-- snapshot it was submitted under. Validity changes only after every applicable approval.
alter table public.leave_extensions
 add column policy_id uuid references public.workflow_policies,
 add column policy_version integer,
 add column policy_snapshot jsonb,
 add column total_hours numeric,
 alter column assigned_approver_id drop not null;
comment on column public.leave_extensions.assigned_approver_id is 'Legacy single reviewer (pre-202610170005). New extensions route through extension_steps.';

create table public.extension_steps (
 id uuid primary key default gen_random_uuid(), extension_id uuid not null references public.leave_extensions, stage_number integer not null check(stage_number>0),
 approver_role public.app_role not null check(approver_role in ('FACULTY','WARDEN')), assigned_approver_id uuid not null references public.profiles,
 status text not null check(status in ('WAITING','PENDING','APPROVED','REJECTED','CANCELLED')), decision_remarks text,
 activated_at timestamptz, decided_at timestamptz, unique(extension_id,stage_number,assigned_approver_id)
);
create index extension_steps_assignee_status on public.extension_steps(assigned_approver_id,status);
create index extension_steps_extension on public.extension_steps(extension_id);
alter table public.extension_steps enable row level security;
revoke all on public.extension_steps from anon, authenticated;
grant select on public.extension_steps to authenticated;
grant all on public.extension_steps to service_role;

-- Extension reviewers who were not part of the original route still need to read the request.
create or replace function public.can_read_request(target uuid) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select public.actor_ok() and exists(select 1 from public.leave_requests r join public.profiles p on p.id=r.student_id where r.id=target and
 (r.student_id=auth.uid() or public.is_admin() or public.in_scope('WARDEN',auth.uid(),p.hostel_id,null)
 or exists(select 1 from public.approval_steps s where s.request_id=r.id and s.assigned_approver_id=auth.uid() and public.in_scope(s.approver_role,auth.uid(),p.hostel_id,p.department_id))
 or exists(select 1 from public.extension_steps es join public.leave_extensions e on e.id=es.extension_id where e.request_id=r.id and es.assigned_approver_id=auth.uid() and public.in_scope(es.approver_role,auth.uid(),p.hostel_id,p.department_id))))
$$;
create policy extension_steps_read on public.extension_steps for select to authenticated using(exists(select 1 from public.leave_extensions e where e.id=extension_id and public.can_read_request(e.request_id)));

-- Same deterministic selection as submit_request.
create function public.match_policy(student public.profiles, kind text, hours numeric, emergency boolean) returns public.workflow_policies language sql stable security definer set search_path=public,pg_temp as $$
 select * from public.workflow_policies where active and effective_from<=now() and public.policy_matches(conditions,student,kind,hours,emergency) order by priority asc,version desc,id limit 1
$$;

create function public.open_extension_steps(ext uuid, pol public.workflow_policies, student public.profiles, emergency boolean) returns void language plpgsql security definer set search_path=public,pg_temp as $$
 declare st jsonb; assignee uuid; target uuid; begin
 select request_id into target from public.leave_extensions where id=ext;
 for st in select value from jsonb_array_elements(pol.stages) loop
 assignee:=public.resolve_approver((st->>'role')::public.app_role,student);
 insert into public.extension_steps(extension_id,stage_number,approver_role,assigned_approver_id,status,activated_at) values(ext,(st->>'stage')::integer,(st->>'role')::public.app_role,assignee,case when (st->>'stage')::integer=1 then 'PENDING' else 'WAITING' end,case when (st->>'stage')::integer=1 then now() end);
 if (st->>'stage')::integer=1 then perform public.notify(assignee,case when emergency then 'Emergency extension needs attention' else 'Extension review assigned' end,'A student requests more leave time. Open Leave extensions to review it.',target); end if;
 end loop; end
$$;

create or replace function public.request_extension(request uuid, return_at timestamptz, reason_text text) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
 declare r public.leave_requests; p public.profiles; pass public.gate_passes; result uuid; settings public.institution_settings; pol public.workflow_policies; hours numeric; begin
 if not public.has_role('STUDENT') then raise exception 'FORBIDDEN: Student ownership is required.'; end if;
 select * into p from public.profiles where id=auth.uid() for update;
 select * into r from public.leave_requests where id=request for update;
 if r.id is null or r.student_id<>auth.uid() then raise exception 'FORBIDDEN: Student ownership is required.'; end if;
 perform public.throttle('extension',10);
 select * into pass from public.gate_passes where request_id=request for update;
 select * into settings from public.institution_settings;
 if r.status<>'APPROVED' or pass.id is null or pass.movement='RETURNED' or pass.pass_status in ('REVOKED','COMPLETED') then raise exception 'NOT_ACTIONABLE: Only an active approved request can be extended.'; end if;
 if pass.movement='NOT_EXITED' and pass.valid_until<now() then raise exception 'PASS_EXPIRED: This pass expired before any exit. Submit a new request instead.'; end if;
 if exists(select 1 from public.leave_extensions where request_id=request and status='PENDING') then raise exception 'EXTENSION_PENDING: An extension for this request is already under review.'; end if;
 if return_at is null or return_at<=r.expected_return_at or return_at<=now() or return_at>r.starts_at+make_interval(days=>settings.max_days) then raise exception 'INVALID_TIME: Extension must be later than the current return and within the duration policy.'; end if;
 if exists(select 1 from jsonb_array_elements_text(settings.blocked_dates) d where d::date between (r.expected_return_at at time zone settings.timezone)::date and (return_at at time zone settings.timezone)::date) then raise exception 'RESTRICTED_DATE: Extension includes a restricted date.'; end if;
 if exists(select 1 from public.leave_requests where student_id=auth.uid() and id<>request and status in ('PENDING','APPROVED') and tstzrange(starts_at,expected_return_at,'[)') && tstzrange(r.starts_at,return_at,'[)')) then raise exception 'OVERLAP: Extension overlaps another request.'; end if;
 -- Re-run routing for the proposed total duration: a longer absence can require more approvers.
 hours:=extract(epoch from return_at-r.starts_at)/3600;
 pol:=public.match_policy(p,r.leave_type,hours,r.priority='EMERGENCY');
 if pol.id is null then raise exception 'NO_POLICY: No active institutional policy covers the extended duration.'; end if;
 insert into public.leave_extensions(request_id,requested_return_at,reason,policy_id,policy_version,policy_snapshot,total_hours) values(request,return_at,reason_text,pol.id,pol.version,to_jsonb(pol),round(hours,2)) returning id into result;
 perform public.open_extension_steps(result,pol,p,r.priority='EMERGENCY');
 update public.leave_requests set updated_at=now() where id=request;
 perform public.notify(auth.uid(),'Extension submitted','Your extension has been routed to the approvers required for the new total duration.',request);
 perform public.log_event('EXTENSION_REQUESTED','EXTENSION',result,null,jsonb_build_object('return_at',return_at,'policy_id',pol.id,'version',pol.version,'total_hours',round(hours,2))); return result; end
$$;

create or replace function public.decide_extension(extension uuid, decision text, remarks_text text default '') returns void language plpgsql security definer set search_path=public,pg_temp as $$
 declare e public.leave_extensions; r public.leave_requests; p public.profiles; pass public.gate_passes; s public.extension_steps; settings public.institution_settings; next_stage integer; a record; begin
 select * into e from public.leave_extensions where id=extension;
 if e.id is null then raise exception 'FORBIDDEN: Extension is not assigned to your active scope.'; end if;
 -- Same lock order as submit/gate: student, request, extension, step.
 perform 1 from public.profiles where id=(select student_id from public.leave_requests where id=e.request_id) for update;
 select * into r from public.leave_requests where id=e.request_id for update;
 select * into e from public.leave_extensions where id=extension for update;
 select * into p from public.profiles where id=r.student_id;
 if decision not in ('APPROVED','REJECTED') or length(coalesce(remarks_text,''))>2000 or (decision='REJECTED' and length(trim(coalesce(remarks_text,'')))<3) then raise exception 'INVALID_DECISION: A rejection requires remarks.'; end if;
 select * into s from public.extension_steps where extension_id=e.id and assigned_approver_id=auth.uid() and status='PENDING' order by stage_number limit 1 for update;
 if s.id is null then
 -- A network retry of this approver's own recorded decision is a no-op.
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
 for a in select assigned_approver_id from public.extension_steps where extension_id=e.id and stage_number=next_stage loop perform public.notify(a.assigned_approver_id,'Extension review ready','The previous extension stage is complete.',r.id); end loop;
 perform public.notify(p.id,'Extension progress','An approver agreed to your extension. Further approval is still required.',r.id);
 else
 if exists(select 1 from public.extension_steps where extension_id=e.id and status<>'APPROVED') then raise exception 'WORKFLOW_INCOMPLETE: Mandatory extension approvals are incomplete.'; end if;
 select * into pass from public.gate_passes where request_id=r.id for update;
 select * into settings from public.institution_settings;
 if r.status<>'APPROVED' or pass.id is null or pass.movement='RETURNED' or pass.pass_status in ('REVOKED','COMPLETED') or e.requested_return_at<=now() or e.requested_return_at>r.starts_at+make_interval(days=>settings.max_days) then raise exception 'NOT_ACTIONABLE: The request is no longer eligible for extension.'; end if;
 if exists(select 1 from public.leave_requests where student_id=p.id and id<>r.id and status in ('PENDING','APPROVED') and tstzrange(starts_at,expected_return_at,'[)') && tstzrange(r.starts_at,e.requested_return_at,'[)')) then raise exception 'OVERLAP: Another request now overlaps the extension.'; end if;
 if exists(select 1 from jsonb_array_elements_text(settings.blocked_dates) d where d::date between (r.expected_return_at at time zone settings.timezone)::date and (e.requested_return_at at time zone settings.timezone)::date) then raise exception 'RESTRICTED_DATE: Extension includes a restricted date.'; end if;
 update public.leave_requests set expected_return_at=e.requested_return_at,updated_at=now() where id=r.id;
 update public.gate_passes set valid_until=e.requested_return_at where id=pass.id;
 update public.gate_qr_tokens set expires_at=least(expires_at,now()) where pass_id=pass.id and consumed_at is null;
 update public.leave_extensions set status='APPROVED',decided_by=auth.uid(),decided_at=now(),remarks=remarks_text where id=e.id;
 perform public.notify(p.id,'Extension approved','Every required approver agreed. Your expected return has been updated.',r.id);
 perform public.log_event('EXTENSION_APPROVED','EXTENSION',e.id,jsonb_build_object('return_at',r.expected_return_at),jsonb_build_object('return_at',e.requested_return_at),remarks_text);
 end if;
 end if;
 update public.leave_requests set updated_at=now() where id=r.id;
 perform public.log_event('EXTENSION_STEP_'||decision,'EXTENSION',e.id,jsonb_build_object('stage',s.stage_number,'role',s.approver_role),jsonb_build_object('status',decision),remarks_text); end
$$;

-- Legacy pending extensions were routed to a single reviewer. Re-evaluate them now; anything that
-- cannot be routed under current policy is closed (never silently approved) and the student told.
do $$ declare x record; pol public.workflow_policies; stu public.profiles; r public.leave_requests; hours numeric; begin
 for x in select * from public.leave_extensions e where e.status='PENDING' and not exists(select 1 from public.extension_steps s where s.extension_id=e.id) loop
 select * into r from public.leave_requests where id=x.request_id;
 select * into stu from public.profiles where id=r.student_id;
 begin
 hours:=extract(epoch from x.requested_return_at-r.starts_at)/3600;
 pol:=public.match_policy(stu,r.leave_type,hours,r.priority='EMERGENCY');
 if pol.id is null then raise exception 'NO_POLICY'; end if;
 update public.leave_extensions set policy_id=pol.id,policy_version=pol.version,policy_snapshot=to_jsonb(pol),total_hours=round(hours,2) where id=x.id;
 perform public.open_extension_steps(x.id,pol,stu,r.priority='EMERGENCY');
 exception when others then
 update public.leave_extensions set status='REJECTED',decided_at=now(),remarks='Closed automatically: this extension could not be re-evaluated against current policy. Please request it again.' where id=x.id;
 perform public.notify(r.student_id,'Extension needs resubmission','Your pending extension could not be re-routed under current policy. Please request it again.',r.id);
 perform public.log_event('EXTENSION_CLOSED_FOR_REVALIDATION','EXTENSION',x.id,null,null,SQLERRM);
 end;
 end loop; end $$;

revoke all on function public.match_policy(public.profiles,text,numeric,boolean), public.open_extension_steps(uuid,public.workflow_policies,public.profiles,boolean) from public, anon, authenticated;
grant execute on function public.match_policy(public.profiles,text,numeric,boolean), public.open_extension_steps(uuid,public.workflow_policies,public.profiles,boolean) to service_role;

do $$ begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then
 alter publication supabase_realtime add table public.leave_extensions, public.extension_steps;
 end if;
end $$;
