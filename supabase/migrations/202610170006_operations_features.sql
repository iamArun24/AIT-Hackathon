-- One round trip for dashboard counters. SECURITY INVOKER: every count is filtered by the caller's RLS.
-- "active" means a pass that can still be used: outside (a late return stays possible) or an issued,
-- unexpired pass. An issued pass whose window closed without an exit is "expired", never "active".
create function public.workspace_metrics() returns jsonb language sql stable security invoker set search_path=public,pg_temp as $$
 select jsonb_build_object(
 'total',(select count(*) from public.leave_requests),
 'pending',(select count(*) from public.leave_requests where status='PENDING'),
 'approved',(select count(*) from public.leave_requests where status='APPROVED'),
 'rejected',(select count(*) from public.leave_requests where status='REJECTED'),
 'active',(select count(*) from public.gate_passes where movement='OUTSIDE' or (movement='NOT_EXITED' and pass_status='ISSUED' and valid_until>=now())),
 'expired',(select count(*) from public.gate_passes where movement='NOT_EXITED' and pass_status='ISSUED' and valid_until<now()),
 'outside',(select count(*) from public.gate_passes where movement='OUTSIDE'),
 'overdue',(select count(*) from public.gate_passes where movement='OUTSIDE' and valid_until<now()),
 'actionable',(select count(*) from public.approval_steps where assigned_approver_id=auth.uid() and status='PENDING'),
 'extensions',(select count(*) from public.extension_steps where assigned_approver_id=auth.uid() and status='PENDING'),
 'unread',(select count(*) from public.notifications where recipient_id=auth.uid() and read_at is null),
 'revision',greatest((select max(updated_at) from public.leave_requests),(select max(recorded_at) from public.gate_events),(select max(coalesce(decided_at,created_at)) from public.leave_extensions))
 )
$$;

-- PostgREST computed field: lets the history view filter without an unbounded id list.
create function public.journey_complete(r public.leave_requests) returns boolean language sql stable security invoker set search_path=public,pg_temp as $$
 select exists(select 1 from public.gate_passes p where p.request_id=r.id and p.movement='RETURNED')
$$;

-- Guard identity search. Shows only passes that can still move and only gate-relevant facts.
-- It never authorizes movement: confirmation still requires a fresh student QR.
create function public.guard_lookup(query text) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
 declare q text; result jsonb; begin
 if not public.has_role('GUARD') then raise exception 'FORBIDDEN: Active security guard access is required.'; end if;
 perform public.throttle('guard_lookup',30);
 q:=trim(coalesce(query,''));
 if length(q)<3 or length(q)>80 then raise exception 'INVALID_INPUT: Enter at least 3 characters of a roll number or name.'; end if;
 q:=replace(replace(replace(q,'\','\\'),'%','\%'),'_','\_');
 select coalesce(jsonb_agg(x order by x.student_name),'[]'::jsonb) into result from (
 select p.id as pass_id,s.full_name as student_name,s.roll_number,s.photo_url,c.name as category,p.movement,p.pass_status,p.valid_from,p.valid_until,
 (p.movement='OUTSIDE' and now()>p.valid_until) as late,
 case when p.movement='OUTSIDE' then 'RETURN' when p.pass_status='ISSUED' and now() between p.valid_from and p.valid_until then 'EXIT' end as next_action
 from public.gate_passes p join public.profiles s on s.id=p.student_id join public.leave_requests r on r.id=p.request_id join public.leave_categories c on c.id=r.category_id
 where (p.movement='OUTSIDE' or (p.movement='NOT_EXITED' and p.pass_status='ISSUED' and p.valid_until>=now()))
 and (s.roll_number ilike q||'%' or s.full_name ilike '%'||q||'%') limit 10) x;
 perform public.log_event('GUARD_LOOKUP','PASS',null,null,jsonb_build_object('query_length',length(trim(query)),'matches',jsonb_array_length(result)));
 return result; end
$$;

-- Admin reassignment of an OPEN approval or extension step. Decisions already recorded are immutable.
create function public.admin_reassign(kind text, step uuid, approver uuid, reason_text text) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
 declare target uuid; parent uuid; current_status text; role_needed public.app_role; previous uuid; stage integer; stu public.profiles; begin
 if not public.is_admin() then raise exception 'FORBIDDEN: Institution administrator required.'; end if;
 if length(trim(coalesce(reason_text,'')))<5 or length(reason_text)>2000 then raise exception 'INVALID_INPUT: Document the reason for reassignment.'; end if;
 if kind='APPROVAL' then select request_id,request_id into target,parent from public.approval_steps where id=step;
 elsif kind='EXTENSION' then select e.request_id,s.extension_id into target,parent from public.extension_steps s join public.leave_extensions e on e.id=s.extension_id where s.id=step;
 else raise exception 'INVALID_OPERATION: Unsupported step type.'; end if;
 if target is null then raise exception 'NOT_FOUND: Step does not exist.'; end if;
 perform 1 from public.leave_requests where id=target for update;
 if kind='APPROVAL' then select status,approver_role,assigned_approver_id,stage_number into current_status,role_needed,previous,stage from public.approval_steps where id=step for update;
 else select status,approver_role,assigned_approver_id,stage_number into current_status,role_needed,previous,stage from public.extension_steps where id=step for update; end if;
 if current_status not in ('PENDING','WAITING') then raise exception 'NOT_ACTIONABLE: Only open steps can be reassigned.'; end if;
 if approver=previous then return step; end if;
 select p.* into stu from public.profiles p join public.leave_requests r on r.student_id=p.id where r.id=target;
 if approver=stu.id then raise exception 'FORBIDDEN: A student cannot approve their own request.'; end if;
 if not public.in_scope(role_needed,approver,stu.hostel_id,stu.department_id) then raise exception 'INVALID_ROLE: The new approver needs an active % role covering this student.',role_needed; end if;
 if kind='APPROVAL' and exists(select 1 from public.approval_steps where request_id=parent and stage_number=stage and assigned_approver_id=approver) or kind='EXTENSION' and exists(select 1 from public.extension_steps where extension_id=parent and stage_number=stage and assigned_approver_id=approver) then raise exception 'CONFLICT: This approver already holds a step in the same stage.'; end if;
 if kind='APPROVAL' then update public.approval_steps set assigned_approver_id=approver where id=step;
 else update public.extension_steps set assigned_approver_id=approver where id=step; end if;
 update public.leave_requests set updated_at=now() where id=target;
 perform public.log_event('STEP_REASSIGNED',kind,step,jsonb_build_object('approver',previous),jsonb_build_object('approver',approver),reason_text);
 if current_status='PENDING' then perform public.notify(approver,'Approval reassigned to you','A campus administrator assigned you an open approval.',target); end if;
 perform public.notify(previous,'Approval reassigned','An open approval was moved to another approver by administration.',target);
 return step; end
$$;

-- Timetable integration: administrators import weekly class blocks; approvers see conflicts.
create table public.timetable_blocks (
 id uuid primary key default gen_random_uuid(), department_id uuid references public.departments, year smallint check(year between 1 and 8), section text,
 weekday smallint not null check(weekday between 1 and 7), starts_at time not null, ends_at time not null, title text not null check(length(trim(title)) between 2 and 120),
 active boolean not null default true, created_by uuid references public.profiles, created_at timestamptz not null default now(), check(ends_at>starts_at)
);
create index timetable_lookup on public.timetable_blocks(department_id,weekday) where active;
alter table public.timetable_blocks enable row level security;
revoke all on public.timetable_blocks from anon, authenticated;
grant select on public.timetable_blocks to authenticated;
grant all on public.timetable_blocks to service_role;
create policy timetable_read on public.timetable_blocks for select to authenticated using(public.actor_ok());

create function public.admin_timetable(operation text, payload jsonb) returns integer language plpgsql security definer set search_path=public,pg_temp as $$
 declare n integer:=0; b jsonb; begin
 if not public.is_admin() then raise exception 'FORBIDDEN: Institution administrator required.'; end if;
 if operation='import' then
 if jsonb_typeof(payload)<>'array' or jsonb_array_length(payload) not between 1 and 500 then raise exception 'INVALID_INPUT: Import 1–500 timetable rows at a time.'; end if;
 for b in select value from jsonb_array_elements(payload) loop
 if nullif(b->>'department_id','') is not null and not exists(select 1 from public.departments where id=(b->>'department_id')::uuid) then raise exception 'INVALID_INPUT: Unknown department in timetable row %.',n+1; end if;
 insert into public.timetable_blocks(department_id,year,section,weekday,starts_at,ends_at,title,created_by) values(nullif(b->>'department_id','')::uuid,nullif(b->>'year','')::smallint,nullif(trim(b->>'section'),''),(b->>'weekday')::smallint,(b->>'starts_at')::time,(b->>'ends_at')::time,trim(b->>'title'),auth.uid());
 n:=n+1; end loop;
 elsif operation='disable' then update public.timetable_blocks set active=false where id=(payload->>'id')::uuid and active; get diagnostics n=row_count;
 else raise exception 'INVALID_OPERATION: Unsupported timetable operation.'; end if;
 perform public.log_event('TIMETABLE_'||upper(operation),'CONFIG',null,null,jsonb_build_object('rows',n)); return n; end
$$;

-- Class blocks overlapping a request, in the institutional timezone. Informational for approvers.
create function public.request_timetable_conflicts(request uuid) returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
 declare r public.leave_requests; stu public.profiles; tz text; result jsonb; begin
 if not public.can_read_request(request) then raise exception 'FORBIDDEN: Request is unavailable.'; end if;
 select * into r from public.leave_requests where id=request;
 select * into stu from public.profiles where id=r.student_id;
 select timezone into tz from public.institution_settings;
 select coalesce(jsonb_agg(jsonb_build_object('date',d::date,'title',b.title,'starts_at',b.starts_at,'ends_at',b.ends_at) order by d,b.starts_at),'[]'::jsonb) into result
 from generate_series((r.starts_at at time zone tz)::date,least((r.expected_return_at at time zone tz)::date,(r.starts_at at time zone tz)::date+31),interval '1 day') d
 join public.timetable_blocks b on b.active and b.weekday=extract(isodow from d)
 and (b.department_id is null or b.department_id=stu.department_id) and (b.year is null or b.year=stu.year) and (b.section is null or b.section=stu.section)
 where ((d::date+b.starts_at) at time zone tz)<r.expected_return_at and ((d::date+b.ends_at) at time zone tz)>r.starts_at;
 return result; end
$$;

-- Private supporting documents. Objects live in a private bucket; downloads use short-lived signed URLs.
create table public.request_attachments (
 id uuid primary key default gen_random_uuid(), request_id uuid not null references public.leave_requests, object_path text not null unique,
 file_name text not null check(length(file_name) between 1 and 200), content_type text not null check(content_type in ('application/pdf','image/jpeg','image/png')),
 size_bytes integer not null check(size_bytes between 1 and 5242880), uploaded_by uuid not null references public.profiles, created_at timestamptz not null default now()
);
create index attachments_request on public.request_attachments(request_id);
alter table public.request_attachments enable row level security;
revoke all on public.request_attachments from anon, authenticated;
grant select on public.request_attachments to authenticated;
grant all on public.request_attachments to service_role;
create policy attachments_read on public.request_attachments for select to authenticated using(public.can_read_request(request_id));
create function public.attachment_request(object_name text) returns uuid language sql immutable set search_path=public,pg_temp as $$
 select case when object_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f-]{36}\.(pdf|jpg|png)$' then split_part(object_name,'/',1)::uuid end
$$;
create function public.register_attachment(request uuid, object_path text, file_name text, content_type text, size_bytes integer) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
 declare r public.leave_requests; result uuid; begin
 select * into r from public.leave_requests where id=request for update;
 if not public.has_role('STUDENT') or r.id is null or r.student_id<>auth.uid() then raise exception 'FORBIDDEN: This request does not belong to you.'; end if;
 if r.status<>'PENDING' then raise exception 'NOT_ACTIONABLE: Documents can be added while a request is pending.'; end if;
 if public.attachment_request(object_path) is distinct from request then raise exception 'INVALID_INPUT: Unexpected document location.'; end if;
 if (select count(*) from public.request_attachments where request_id=request)>=5 then raise exception 'LIMIT_REACHED: A request can hold up to five documents.'; end if;
 perform public.throttle('attachment',20);
 insert into public.request_attachments(request_id,object_path,file_name,content_type,size_bytes,uploaded_by) values(request,object_path,left(regexp_replace(file_name,'[\r\n\t/\\]','_','g'),200),content_type,size_bytes,auth.uid()) returning id into result;
 update public.leave_requests set updated_at=now() where id=request;
 perform public.log_event('ATTACHMENT_ADDED','REQUEST',request,null,jsonb_build_object('attachment',result,'type',content_type,'size',size_bytes)); return result; end
$$;
do $$ begin
 if exists(select 1 from pg_namespace where nspname='storage') and exists(select 1 from pg_tables where schemaname='storage' and tablename='buckets') then
 insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('request-attachments','request-attachments',false,5242880,array['application/pdf','image/jpeg','image/png']) on conflict(id) do nothing;
 execute $p$create policy campusflow_attachment_upload on storage.objects for insert to authenticated with check(bucket_id='request-attachments' and exists(select 1 from public.leave_requests r where r.id=public.attachment_request(name) and r.student_id=auth.uid() and r.status='PENDING' and public.has_role('STUDENT')))$p$;
 execute $p$create policy campusflow_attachment_read on storage.objects for select to authenticated using(bucket_id='request-attachments' and public.attachment_request(name) is not null and public.can_read_request(public.attachment_request(name)))$p$;
 -- Lets an uploader remove an object that was never registered (failed registration cleanup).
 begin
 execute $p$create policy campusflow_attachment_cleanup on storage.objects for delete to authenticated using(bucket_id='request-attachments' and owner_id=auth.uid()::text and not exists(select 1 from public.request_attachments a where a.object_path=name))$p$;
 exception when undefined_column then
 execute $p$create policy campusflow_attachment_cleanup on storage.objects for delete to authenticated using(bucket_id='request-attachments' and owner=auth.uid() and not exists(select 1 from public.request_attachments a where a.object_path=name))$p$;
 end;
 end if;
end $$;

-- Outbound workflow email queue, drained by the protected scheduler with a configured provider.
alter table public.notifications add column emailed_at timestamptz, add column email_attempts smallint not null default 0;
create index notifications_email_queue on public.notifications(created_at) where emailed_at is null;
create function public.claim_email_batch(batch_size integer default 50) returns table(id uuid, email text, full_name text, title text, message text, related_entity_id uuid) language plpgsql security definer set search_path=public,pg_temp as $$
 begin
 return query with picked as (
 select n.id from public.notifications n where n.emailed_at is null and n.email_attempts<3 and n.created_at>now()-interval '2 days' order by n.created_at limit least(greatest(batch_size,1),200) for update skip locked
 ), bumped as (update public.notifications n set email_attempts=n.email_attempts+1 from picked where n.id=picked.id returning n.*)
 select b.id,p.email,p.full_name,b.title,b.message,b.related_entity_id from bumped b join public.profiles p on p.id=b.recipient_id where p.account_status='ACTIVE';
 end
$$;
create function public.mark_emailed(ids uuid[]) returns integer language sql security definer set search_path=public,pg_temp as $$
 with done as (update public.notifications set emailed_at=now() where id=any(ids) and emailed_at is null returning 1) select count(*)::integer from done
$$;

-- Web invitations: the server invites through Supabase Auth with the service key, then this function
-- (service role only) re-checks the inviting actor is an active administrator before granting access.
create function public.admin_provision(actor uuid, new_user uuid, payload jsonb) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
 declare role_value public.app_role; scope text; scope_value uuid; begin
 if not public.in_scope('ADMIN',actor,null,null,null) then raise exception 'FORBIDDEN: Institution administrator required.'; end if;
 role_value:=(payload->>'role')::public.app_role; scope:=coalesce(payload->>'scope_type','INSTITUTION'); scope_value:=nullif(payload->>'scope_id','')::uuid;
 if role_value='ADMIN' and scope<>'INSTITUTION' then raise exception 'INVALID_SCOPE: Admin requires institution scope.'; end if;
 if (scope='INSTITUTION')<>(scope_value is null) or scope='HOSTEL' and not exists(select 1 from public.hostels where id=scope_value) or scope='DEPARTMENT' and not exists(select 1 from public.departments where id=scope_value) or scope='GATE' and not exists(select 1 from public.campus_gates where id=scope_value) then raise exception 'INVALID_SCOPE: Scope does not exist.'; end if;
 if payload->>'residency_type'='HOSTELLER' and nullif(payload->>'hostel_id','') is null then raise exception 'INVALID_PROFILE: A hostel resident needs a hostel.'; end if;
 insert into public.profiles(id,full_name,email,roll_number,department_id,residency_type,hostel_id,year,section)
 values(new_user,trim(payload->>'full_name'),lower(payload->>'email'),nullif(trim(payload->>'roll_number'),''),nullif(payload->>'department_id','')::uuid,coalesce(payload->>'residency_type','DAY_SCHOLAR'),nullif(payload->>'hostel_id','')::uuid,nullif(payload->>'year','')::smallint,nullif(trim(payload->>'section'),''))
 on conflict(id) do nothing;
 insert into public.user_roles(user_id,role,scope_type,scope_id) values(new_user,role_value,scope,scope_value) on conflict(user_id,role,scope_type,scope_id) do update set active=true;
 insert into public.audit_logs(actor_id,action,entity_type,entity_id,new_state) values(actor,'USER_INVITED','PROFILE',new_user,payload-'email'||jsonb_build_object('email_domain',split_part(payload->>'email','@',2)));
 return new_user; end
$$;

-- Configuration health for administrators and the setup checker. Reports gaps; changes nothing.
create function public.setup_diagnostics() returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
 declare stu public.profiles; faculty_gaps jsonb:='[]'; warden_gaps jsonb:='[]'; checked integer:=0; begin
 if not (public.is_admin() or coalesce(nullif(current_setting('request.jwt.claim.role',true),''),nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role','')='service_role') then raise exception 'FORBIDDEN: Institution administrator required.'; end if;
 for stu in select p.* from public.profiles p join public.user_roles r on r.user_id=p.id and r.role='STUDENT' and r.active where p.account_status='ACTIVE' order by p.full_name limit 2000 loop
 checked:=checked+1;
 begin perform public.resolve_approver('FACULTY',stu); exception when others then if jsonb_array_length(faculty_gaps)<25 then faculty_gaps:=faculty_gaps||jsonb_build_object('id',stu.id,'name',stu.full_name,'problem',SQLERRM); end if; end;
 if stu.residency_type='HOSTELLER' then
 begin perform public.resolve_approver('WARDEN',stu); exception when others then if jsonb_array_length(warden_gaps)<25 then warden_gaps:=warden_gaps||jsonb_build_object('id',stu.id,'name',stu.full_name,'problem',SQLERRM); end if; end;
 end if;
 end loop;
 return jsonb_build_object(
 'active_admins',(select count(*) from public.user_roles r join public.profiles p on p.id=r.user_id where r.role='ADMIN' and r.active and p.account_status='ACTIVE'),
 'active_students',(select count(distinct r.user_id) from public.user_roles r where r.role='STUDENT' and r.active),
 'students_checked',checked,
 'active_policies',(select count(*) from public.workflow_policies where active),
 'active_gates',(select count(*) from public.campus_gates where active),
 'active_categories',(select count(*) from public.leave_categories where active),
 'gates_without_guard',(select coalesce(jsonb_agg(g.name),'[]'::jsonb) from public.campus_gates g where g.active and not exists(select 1 from public.user_roles r join public.profiles p on p.id=r.user_id where r.role='GUARD' and r.active and p.account_status='ACTIVE' and (r.scope_type='INSTITUTION' or r.scope_id=g.id))),
 'hostels_without_warden',(select coalesce(jsonb_agg(h.name),'[]'::jsonb) from public.hostels h where not exists(select 1 from public.user_roles r join public.profiles p on p.id=r.user_id where r.role='WARDEN' and r.active and p.account_status='ACTIVE' and (r.scope_type='INSTITUTION' or r.scope_id=h.id))),
 'assignments_without_role',(select count(*) from public.approver_assignments a where a.active and not exists(select 1 from public.user_roles r where r.user_id=a.approver_id and r.role=a.role and r.active)),
 'students_without_faculty_route',faculty_gaps,
 'hostellers_without_warden_route',warden_gaps,
 'demo_records',(select count(*) from public.profiles where email like '%@demo.campusflow.test'),
 'schema_version','202610170006'
 ); end
$$;

create function public.mark_all_notifications() returns integer language plpgsql security definer set search_path=public,pg_temp as $$
 declare n integer; begin
 if not public.actor_ok() then raise exception 'UNAUTHORIZED: Active account required.'; end if;
 update public.notifications set read_at=now() where recipient_id=auth.uid() and read_at is null;
 get diagnostics n=row_count; return n; end
$$;

revoke all on function public.setup_diagnostics(), public.mark_all_notifications(), public.workspace_metrics(), public.journey_complete(public.leave_requests), public.guard_lookup(text), public.admin_reassign(text,uuid,uuid,text), public.admin_timetable(text,jsonb), public.request_timetable_conflicts(uuid), public.attachment_request(text), public.register_attachment(uuid,text,text,text,integer), public.claim_email_batch(integer), public.mark_emailed(uuid[]), public.admin_provision(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.setup_diagnostics(), public.mark_all_notifications(), public.workspace_metrics(), public.journey_complete(public.leave_requests), public.guard_lookup(text), public.admin_reassign(text,uuid,uuid,text), public.admin_timetable(text,jsonb), public.request_timetable_conflicts(uuid), public.attachment_request(text), public.register_attachment(uuid,text,text,text,integer) to authenticated;
grant execute on function public.setup_diagnostics(), public.mark_all_notifications(), public.workspace_metrics(), public.journey_complete(public.leave_requests), public.guard_lookup(text), public.admin_reassign(text,uuid,uuid,text), public.admin_timetable(text,jsonb), public.request_timetable_conflicts(uuid), public.attachment_request(text), public.register_attachment(uuid,text,text,text,integer), public.claim_email_batch(integer), public.mark_emailed(uuid[]), public.admin_provision(uuid,uuid,jsonb) to service_role;
grant all on all tables in schema public to service_role;
