-- Let the assigned, active technician correct a visit record without creating a duplicate.
create or replace function public.update_repair_visit_record(
  p_visit_id uuid,
  p_outcome text,
  p_note text default ''
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in is required' using errcode = '42501';
  end if;

  if p_outcome is null or p_outcome not in (
    'parts_required', 'follow_up_required', 'customer_unavailable', 'customer_rescheduled'
  ) then
    raise exception 'Choose a valid visit outcome';
  end if;
  if length(coalesce(p_note, '')) > 1200 then
    raise exception 'Visit note is too long';
  end if;

  select vr.repair_request_id
    into v_request_id
    from public.repair_visit_records as vr
    join public.repair_requests as rr on rr.id = vr.repair_request_id
    join public.technician_profiles as tp on tp.user_id = auth.uid() and tp.is_active
   where vr.id = p_visit_id
     and vr.technician_id = auth.uid()
     and rr.assigned_technician_id = auth.uid()
     and rr.status not in ('completed', 'cancelled')
   for update of vr, rr;

  if v_request_id is null then
    raise exception 'Only the assigned active technician can edit this visit record' using errcode = '42501';
  end if;

  update public.repair_visit_records
     set outcome = p_outcome,
         note = trim(coalesce(p_note, ''))
   where id = p_visit_id
     and technician_id = auth.uid();

  insert into public.operations_audit_log(actor_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'repair_visit_record_updated',
    'repair',
    v_request_id::text,
    jsonb_build_object('visit_id', p_visit_id, 'outcome', p_outcome)
  );

  return true;
end;
$$;

revoke all on function public.update_repair_visit_record(uuid, text, text) from public, anon;
grant execute on function public.update_repair_visit_record(uuid, text, text) to authenticated;
