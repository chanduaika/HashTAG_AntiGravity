create table if not exists public.hashtag_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'admin' check (role in ('owner','admin')),
  created_at timestamptz not null default pg_catalog.now()
);
alter table public.hashtag_admins enable row level security;
revoke all on public.hashtag_admins from anon, authenticated;
grant select (user_id,role,created_at) on public.hashtag_admins to authenticated;
drop policy if exists "Admins can read own admin role" on public.hashtag_admins;
create policy "Admins can read own admin role" on public.hashtag_admins
  for select to authenticated using (user_id=(select auth.uid()));

alter table public.technician_applications
  add column if not exists reviewed_by uuid references auth.users(id) on delete set null;
grant update (status,reviewed_at,reviewed_by) on public.technician_applications to authenticated;
drop policy if exists "Admins read all technician applications" on public.technician_applications;
create policy "Admins read all technician applications" on public.technician_applications
  for select to authenticated
  using (exists (select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin')));
drop policy if exists "Admins review technician applications" on public.technician_applications;
create policy "Admins review technician applications" on public.technician_applications
  for update to authenticated
  using (exists (select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin')))
  with check (exists (select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin')));

alter table public.technician_profiles
  add column if not exists contact_phone text not null default '';
drop policy if exists "Admins read technician directory" on public.technician_profiles;
create policy "Admins read technician directory" on public.technician_profiles
  for select to authenticated
  using (exists (select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin')));

drop policy if exists "Admins read service jobs" on public.repair_requests;
create policy "Admins read service jobs" on public.repair_requests
  for select to authenticated
  using (exists (select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin')));
grant select (postal_code) on public.repair_requests to authenticated;

create table if not exists public.admin_audit_log (
  id bigint generated always as identity primary key,
  admin_id uuid not null references auth.users(id),
  action text not null check (action in ('technician_application_approved','technician_application_rejected','technician_activated','technician_suspended')),
  target_user_id uuid not null references auth.users(id) on delete cascade,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default pg_catalog.now()
);
alter table public.admin_audit_log enable row level security;
revoke all on public.admin_audit_log from anon, authenticated;
grant select on public.admin_audit_log to authenticated;
create index if not exists admin_audit_log_created_idx on public.admin_audit_log(created_at desc);
drop policy if exists "Admins read admin audit log" on public.admin_audit_log;
create policy "Admins read admin audit log" on public.admin_audit_log
  for select to authenticated
  using (exists (select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin')));

create or replace function public.admin_review_technician_application(p_user_id uuid, p_decision text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_application public.technician_applications%rowtype;
  v_admin uuid := auth.uid();
begin
  if v_admin is null or not exists (
    select 1 from public.hashtag_admins a where a.user_id=v_admin and a.role in ('owner','admin')
  ) then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  if p_decision not in ('approved','rejected') then
    raise exception 'Decision must be approved or rejected' using errcode='22023';
  end if;
  select * into v_application from public.technician_applications
    where user_id=p_user_id and status='pending' for update;
  if not found then
    raise exception 'Pending technician application not found' using errcode='P0002';
  end if;
  if p_decision='approved' then
    insert into public.technician_profiles(user_id,display_name,service_base,contact_phone,is_active)
    values(v_application.user_id,v_application.display_name,v_application.service_base,v_application.contact_phone,true)
    on conflict(user_id) do update set
      display_name=excluded.display_name,
      service_base=excluded.service_base,
      contact_phone=excluded.contact_phone,
      is_active=true;
  end if;
  update public.technician_applications
    set status=p_decision,reviewed_at=pg_catalog.now(),reviewed_by=v_admin
    where user_id=p_user_id;
  insert into public.admin_audit_log(admin_id,action,target_user_id,details)
  values(v_admin,
    case when p_decision='approved' then 'technician_application_approved' else 'technician_application_rejected' end,
    p_user_id,
    pg_catalog.jsonb_build_object('service_base',v_application.service_base));
end;
$$;
revoke all on function public.admin_review_technician_application(uuid,text) from public,anon,authenticated;
grant execute on function public.admin_review_technician_application(uuid,text) to authenticated;

create or replace function public.admin_set_technician_active(p_user_id uuid, p_is_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := auth.uid();
begin
  if v_admin is null or not exists (
    select 1 from public.hashtag_admins a where a.user_id=v_admin and a.role in ('owner','admin')
  ) then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  update public.technician_profiles set is_active=p_is_active where user_id=p_user_id;
  if not found then
    raise exception 'Technician profile not found' using errcode='P0002';
  end if;
  insert into public.admin_audit_log(admin_id,action,target_user_id)
  values(v_admin,case when p_is_active then 'technician_activated' else 'technician_suspended' end,p_user_id);
end;
$$;
revoke all on function public.admin_set_technician_active(uuid,boolean) from public,anon,authenticated;
grant execute on function public.admin_set_technician_active(uuid,boolean) to authenticated;
