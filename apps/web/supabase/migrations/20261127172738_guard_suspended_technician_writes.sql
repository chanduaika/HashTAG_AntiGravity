-- Prevent suspended technicians with an already-open session from continuing job writes.
create or replace function public.guard_active_assigned_technician_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_actor uuid;
  v_request_id uuid;
  v_assigned uuid;
  v_row jsonb;
begin
  if v_uid is null then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  if tg_table_name = 'repair_requests' then
    if tg_op = 'DELETE' then
      v_assigned := old.assigned_technician_id;
    elsif tg_op = 'UPDATE' and old.assigned_technician_id = v_uid then
      v_assigned := v_uid;
    else
      v_assigned := new.assigned_technician_id;
    end if;
    if v_assigned is distinct from v_uid then
      return case when tg_op = 'DELETE' then old else new end;
    end if;
    if not exists (select 1 from public.technician_profiles tp where tp.user_id = v_uid and tp.is_active) then
      raise exception 'This technician account is suspended or inactive' using errcode = '42501';
    end if;
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  v_row := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_request_id := nullif(v_row->>'repair_request_id','')::uuid;

  if tg_table_name = 'repair_messages' then
    if v_row->>'author_role' <> 'technician' then
      return case when tg_op = 'DELETE' then old else new end;
    end if;
    v_actor := nullif(v_row->>'author_id','')::uuid;
  elsif tg_table_name = 'repair_evidence' then
    v_actor := nullif(v_row->>'uploaded_by','')::uuid;
    select r.assigned_technician_id into v_assigned from public.repair_requests r where r.id = v_request_id;
    if v_assigned is distinct from v_uid then
      return case when tg_op = 'DELETE' then old else new end;
    end if;
  else
    v_actor := nullif(v_row->>'technician_id','')::uuid;
  end if;

  if v_actor is distinct from v_uid then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if not exists (select 1 from public.technician_profiles tp where tp.user_id = v_uid and tp.is_active) then
    raise exception 'This technician account is suspended or inactive' using errcode = '42501';
  end if;
  if not exists (select 1 from public.repair_requests r where r.id = v_request_id and r.assigned_technician_id = v_uid) then
    raise exception 'This job is not assigned to your technician account' using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

revoke all on function public.guard_active_assigned_technician_write() from public, anon, authenticated;

drop trigger if exists guard_active_technician_repair_requests on public.repair_requests;
create trigger guard_active_technician_repair_requests
before insert or update or delete on public.repair_requests
for each row execute function public.guard_active_assigned_technician_write();

do $$
declare
  t text;
begin
  foreach t in array array['repair_estimates','repair_evidence','repair_internal_notes','repair_messages','repair_part_reservations','repair_part_usage','repair_payments','repair_visit_records'] loop
    execute format('drop trigger if exists guard_active_technician_write on public.%I', t);
    execute format('create trigger guard_active_technician_write before insert or update or delete on public.%I for each row execute function public.guard_active_assigned_technician_write()', t);
  end loop;
end;
$$;
