create or replace function public.request_repair_coordinator_help(p_request_id uuid, p_reason text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare v_uid uuid := auth.uid(); v_status text; v_count integer;
begin
  if v_uid is null or length(trim(coalesce(p_reason,''))) not between 5 and 1600 then
    raise exception 'Enter a reason between 5 and 1600 characters';
  end if;
  select r.status into v_status from public.repair_requests r
  where r.id=p_request_id and r.assigned_technician_id=v_uid for update;
  if not found or v_status in ('completed','cancelled','needs_coordinator') then
    raise exception 'This job cannot be sent for coordinator review';
  end if;
  insert into public.repair_internal_notes (repair_request_id,technician_id,note)
  values (p_request_id,v_uid,'COORDINATOR / REASSIGNMENT REQUEST: ' || trim(p_reason));
  update public.repair_requests set status='needs_coordinator',updated_at=now() where id=p_request_id;
  get diagnostics v_count = row_count;
  return v_count=1;
end;
$$;
revoke all on function public.request_repair_coordinator_help(uuid,text) from public, anon;
grant execute on function public.request_repair_coordinator_help(uuid,text) to authenticated;
