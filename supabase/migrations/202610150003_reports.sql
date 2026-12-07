create function public.admin_analytics(filters jsonb default '{}') returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
 declare output jsonb; begin
 if not public.is_admin() then raise exception 'FORBIDDEN: Administrator required.'; end if;
 with filtered as (
 select r.* from public.leave_requests r join public.profiles p on p.id=r.student_id where
 (nullif(filters->>'from','') is null or r.submitted_at>=(filters->>'from')::timestamptz) and
 (nullif(filters->>'to','') is null or r.submitted_at<(filters->>'to')::timestamptz) and
 (nullif(filters->>'department','') is null or p.department_id=(filters->>'department')::uuid) and
 (nullif(filters->>'hostel','') is null or p.hostel_id=(filters->>'hostel')::uuid) and
 (nullif(filters->>'type','') is null or r.leave_type=filters->>'type') and
 (nullif(filters->>'status','') is null or r.status=filters->>'status') and
 (nullif(filters->>'authority','') is null or exists(select 1 from public.approval_steps a where a.request_id=r.id and a.assigned_approver_id=(filters->>'authority')::uuid))
 ), volume as (select (submitted_at at time zone (select timezone from public.institution_settings))::date as day,count(*) as count from filtered group by 1 order by 1 desc limit 60), categories as (select c.name,count(*) as count from filtered f join public.leave_categories c on c.id=f.category_id group by c.name), departments as (select coalesce(d.name,'Unassigned') as name,count(*) filter(where f.status='APPROVED') as approved,count(*) filter(where f.status='REJECTED') as rejected from filtered f join public.profiles p on p.id=f.student_id left join public.departments d on d.id=p.department_id group by d.name), workload as (select p.full_name as name,s.approver_role as role,count(*) filter(where s.status='PENDING') as pending,count(*) filter(where s.status='APPROVED') as approved from public.approval_steps s join filtered f on f.id=s.request_id join public.profiles p on p.id=s.assigned_approver_id group by p.full_name,s.approver_role)
 select jsonb_build_object('total',(select count(*) from filtered),'average_hours',(select coalesce(round(avg(extract(epoch from finalized_at-submitted_at)/3600)::numeric,1),0) from filtered where status in ('APPROVED','REJECTED')),'volume',coalesce((select jsonb_agg(v order by day) from volume v),'[]'::jsonb),'categories',coalesce((select jsonb_agg(c) from categories c),'[]'::jsonb),'departments',coalesce((select jsonb_agg(d) from departments d),'[]'::jsonb),'workload',coalesce((select jsonb_agg(w) from workload w),'[]'::jsonb)) into output;
 return output; end
$$;
revoke all on function public.admin_analytics(jsonb) from public,anon;
grant execute on function public.admin_analytics(jsonb) to authenticated,service_role;
