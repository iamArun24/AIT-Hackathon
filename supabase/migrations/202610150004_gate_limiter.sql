-- Catch transition errors in an inner subtransaction so failed attempts still consume the rate budget.
create function public.guard_confirm_limited(credential text, gate uuid, direction text, command uuid) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
 declare result jsonb; begin
 perform public.rate_gate();
 if credential !~ '^[a-f0-9]{64}$' then return jsonb_build_object('error','INVALID_TOKEN: Invalid credential format.'); end if;
 begin result:=public.confirm_gate(credential,gate,direction,command); exception when others then return jsonb_build_object('error',SQLERRM); end;
 return result; end
$$;
revoke all on function public.confirm_gate(text,uuid,text,uuid) from authenticated;
revoke all on function public.guard_confirm_limited(text,uuid,text,uuid) from public,anon;
grant execute on function public.guard_confirm_limited(text,uuid,text,uuid) to authenticated,service_role;
