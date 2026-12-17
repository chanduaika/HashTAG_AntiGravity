grant update (status,reviewed_at,reviewed_by) on public.technician_applications to authenticated;
drop policy if exists "Admins review technician applications" on public.technician_applications;
create policy "Admins review technician applications" on public.technician_applications
  for update to authenticated
  using (exists (select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin')))
  with check (exists (select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin')));

create or replace function public.admin_review_technician_application(p_user_id uuid, p_decision text)
returns void language plpgsql security invoker set search_path = '' as $$
declare v_admin uuid := auth.uid();
begin
  if v_admin is null or not exists (select 1 from public.hashtag_admins a where a.user_id=v_admin and a.role in ('owner','admin')) then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  if p_decision not in ('approved','rejected') then
    raise exception 'Decision must be approved or rejected' using errcode='22023';
  end if;
  update public.technician_applications
    set status=p_decision,reviewed_at=pg_catalog.now(),reviewed_by=v_admin
    where user_id=p_user_id and status='pending';
  if not found then raise exception 'Pending technician application not found' using errcode='P0002'; end if;
end;
$$;
revoke all on function public.admin_review_technician_application(uuid,text) from public,anon;
grant execute on function public.admin_review_technician_application(uuid,text) to authenticated;

grant update (is_active) on public.technician_profiles to authenticated;
drop policy if exists "Admins update technician access" on public.technician_profiles;
create policy "Admins update technician access" on public.technician_profiles
  for update to authenticated
  using (exists (select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin')))
  with check (exists (select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin')));

create or replace function public.admin_set_technician_active(p_user_id uuid, p_is_active boolean)
returns void language plpgsql security invoker set search_path = '' as $$
declare v_admin uuid := auth.uid();
begin
  if v_admin is null or not exists (select 1 from public.hashtag_admins a where a.user_id=v_admin and a.role in ('owner','admin')) then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  update public.technician_profiles set is_active=p_is_active where user_id=p_user_id;
  if not found then raise exception 'Technician profile not found' using errcode='P0002'; end if;
end;
$$;
revoke all on function public.admin_set_technician_active(uuid,boolean) from public,anon;
grant execute on function public.admin_set_technician_active(uuid,boolean) to authenticated;

create or replace function public.audit_admin_technician_application_status()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_admin uuid := auth.uid();
begin
  if new.status is not distinct from old.status then return new; end if;
  if v_admin is null or not exists (select 1 from public.hashtag_admins a where a.user_id=v_admin and a.role in ('owner','admin')) then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  if old.status <> 'pending' or new.status not in ('approved','rejected') then
    raise exception 'Only a pending application can be approved or rejected' using errcode='22023';
  end if;
  new.reviewed_at := pg_catalog.now();
  new.reviewed_by := v_admin;
  if new.status='approved' then
    insert into public.technician_profiles(user_id,display_name,service_base,contact_phone,is_active)
    values(new.user_id,new.display_name,new.service_base,new.contact_phone,true)
    on conflict(user_id) do update set
      display_name=excluded.display_name,service_base=excluded.service_base,
      contact_phone=excluded.contact_phone,is_active=true;
  end if;
  insert into public.admin_audit_log(admin_id,action,target_user_id,details)
  values(v_admin,case when new.status='approved' then 'technician_application_approved' else 'technician_application_rejected' end,
    new.user_id,pg_catalog.jsonb_build_object('service_base',new.service_base));
  return new;
end;
$$;
revoke all on function public.audit_admin_technician_application_status() from public,anon,authenticated;
drop trigger if exists admin_technician_application_status_trigger on public.technician_applications;
create trigger admin_technician_application_status_trigger
  before update of status on public.technician_applications
  for each row execute function public.audit_admin_technician_application_status();

create or replace function public.audit_admin_technician_profile_status()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_admin uuid := auth.uid();
begin
  if new.is_active is not distinct from old.is_active then return new; end if;
  if v_admin is null or not exists (select 1 from public.hashtag_admins a where a.user_id=v_admin and a.role in ('owner','admin')) then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  insert into public.admin_audit_log(admin_id,action,target_user_id)
  values(v_admin,case when new.is_active then 'technician_activated' else 'technician_suspended' end,new.user_id);
  return new;
end;
$$;
revoke all on function public.audit_admin_technician_profile_status() from public,anon,authenticated;
drop trigger if exists admin_technician_profile_status_trigger on public.technician_profiles;
create trigger admin_technician_profile_status_trigger
  before update of is_active on public.technician_profiles
  for each row execute function public.audit_admin_technician_profile_status();
