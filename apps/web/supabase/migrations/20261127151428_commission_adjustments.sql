create table if not exists public.technician_commission_adjustments (
  id uuid primary key default gen_random_uuid(),
  technician_id uuid not null references public.technician_profiles(user_id) on delete cascade,
  amount numeric(10,2) not null check(amount<>0),
  reason text not null check(length(trim(reason)) between 5 and 1000),
  period_start date not null,
  period_end date not null check(period_end>=period_start),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index if not exists technician_commission_adjustments_owner_idx on public.technician_commission_adjustments(technician_id,period_start desc);
alter table public.technician_commission_adjustments enable row level security;
revoke all on public.technician_commission_adjustments from anon,authenticated;
grant select,insert on public.technician_commission_adjustments to authenticated;
create policy "Technicians and admins read commission adjustments" on public.technician_commission_adjustments for select to authenticated using(
  technician_id=(select auth.uid()) or exists(select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin'))
);
create policy "Admins issue commission adjustments" on public.technician_commission_adjustments for insert to authenticated with check(
  created_by=(select auth.uid()) and exists(select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin'))
);

create or replace function public.admin_create_technician_commission_adjustment(p_technician_id uuid,p_amount numeric,p_reason text,p_period_start date,p_period_end date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if auth.uid() is null or not exists(select 1 from public.hashtag_admins a where a.user_id=auth.uid() and a.role in ('owner','admin')) then raise exception 'Administrator access required' using errcode='42501'; end if;
  if not exists(select 1 from public.technician_profiles t where t.user_id=p_technician_id) then raise exception 'Technician profile not found'; end if;
  if p_amount is null or p_amount=0 or length(trim(coalesce(p_reason,'')))<5 or p_period_start is null or p_period_end<p_period_start then raise exception 'Enter a non-zero adjustment, reason and valid period'; end if;
  insert into public.technician_commission_adjustments(technician_id,amount,reason,period_start,period_end,created_by)
  values(p_technician_id,p_amount,trim(p_reason),p_period_start,p_period_end,auth.uid()) returning id into v_id;
  insert into public.operations_audit_log(actor_id,action,target_type,target_id,details)
  values(auth.uid(),'technician_commission_adjustment','technician',p_technician_id::text,jsonb_build_object('amount',p_amount,'reason',trim(p_reason),'period_start',p_period_start,'period_end',p_period_end));
  return v_id;
end; $$;
revoke all on function public.admin_create_technician_commission_adjustment(uuid,numeric,text,date,date) from public,anon;
grant execute on function public.admin_create_technician_commission_adjustment(uuid,numeric,text,date,date) to authenticated;
