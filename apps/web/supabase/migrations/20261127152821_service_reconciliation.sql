-- Explicit service-visit, stock-count and commission-payout records.
create table if not exists public.repair_visit_records (
  id uuid primary key default gen_random_uuid(),
  repair_request_id uuid not null references public.repair_requests(id) on delete cascade,
  technician_id uuid not null references public.technician_profiles(user_id),
  service_base text not null,
  outcome text not null check(outcome in ('parts_required','follow_up_required','customer_unavailable','customer_rescheduled','repair_completed')),
  note text not null default '' check(length(note)<=1200),
  visited_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists repair_visit_records_request_idx on public.repair_visit_records(repair_request_id,visited_at);
create index if not exists repair_visit_records_tech_idx on public.repair_visit_records(technician_id,visited_at desc);
alter table public.repair_visit_records enable row level security;
revoke all on public.repair_visit_records from anon,authenticated;
grant select on public.repair_visit_records to authenticated;
revoke insert on public.repair_visit_records from authenticated;
create policy "Assigned technicians and admins read visit records" on public.repair_visit_records for select to authenticated using(
  technician_id=(select auth.uid()) or exists(select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin'))
);
create policy "Assigned technicians record visits" on public.repair_visit_records for insert to authenticated with check(
  technician_id=(select auth.uid()) and exists(select 1 from public.repair_requests r where r.id=repair_request_id and r.assigned_technician_id=(select auth.uid()) and r.service_base=service_base and r.status not in ('completed','cancelled'))
);

create or replace function public.record_repair_visit(p_request_id uuid,p_outcome text,p_note text default '')
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_req public.repair_requests%rowtype; v_id uuid;
begin
  select * into v_req from public.repair_requests where id=p_request_id and assigned_technician_id=auth.uid() for update;
  if not found or v_req.status in ('completed','cancelled') then raise exception 'Only the assigned technician can record a visit for an active job' using errcode='42501'; end if;
  if p_outcome is null or p_outcome not in ('parts_required','follow_up_required','customer_unavailable','customer_rescheduled') then raise exception 'Choose a valid visit outcome'; end if;
  if length(coalesce(p_note,''))>1200 then raise exception 'Visit note is too long'; end if;
  insert into public.repair_visit_records(repair_request_id,technician_id,service_base,outcome,note)
  values(p_request_id,auth.uid(),v_req.service_base,p_outcome,trim(coalesce(p_note,''))) returning id into v_id;
  insert into public.operations_audit_log(actor_id,action,target_type,target_id,details)
  values(auth.uid(),'repair_visit_recorded','repair',p_request_id::text,jsonb_build_object('outcome',p_outcome,'service_base',v_req.service_base));
  return v_id;
end; $$;
revoke all on function public.record_repair_visit(uuid,text,text) from public,anon;
grant execute on function public.record_repair_visit(uuid,text,text) to authenticated;

-- Mark the most recent visit as completed when completion follows on the same workday;
-- otherwise completion itself is recorded as another in-person visit.
create or replace function public.complete_repair_job(p_request_id uuid,p_checklist jsonb,p_completion_note text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_req public.repair_requests%rowtype; v_count integer; v_receipt text; v_last_visit public.repair_visit_records%rowtype;
begin
  select * into v_req from public.repair_requests where id=p_request_id and assigned_technician_id=auth.uid() for update;
  if not found or v_req.status<>'repair_in_progress' then raise exception 'Only the assigned technician can complete an approved repair'; end if;
  if jsonb_typeof(p_checklist)<>'object' or not coalesce((p_checklist->>'inspection_recorded')::boolean,false)
    or not coalesce((p_checklist->>'customer_approval_confirmed')::boolean,false)
    or not coalesce((p_checklist->>'parts_recorded')::boolean,false)
    or not coalesce((p_checklist->>'functional_test_passed')::boolean,false)
    or not coalesce((p_checklist->>'completion_explained')::boolean,false) then raise exception 'Complete every required job checklist item first'; end if;
  if length(trim(coalesce(p_completion_note,'')))<10 then raise exception 'Add a short completion summary for the customer'; end if;
  if not exists(select 1 from public.repair_evidence e where e.repair_request_id=p_request_id and e.uploaded_by=auth.uid()) then raise exception 'Upload at least one repair completion photo or video before completing this job'; end if;
  if not exists(select 1 from public.repair_estimates e where e.repair_request_id=p_request_id and e.status='approved') then raise exception 'Customer approval is required before completing paid work'; end if;
  select * into v_last_visit from public.repair_visit_records where repair_request_id=p_request_id order by visited_at desc limit 1 for update;
  if found and v_last_visit.visited_at >= now()-interval '12 hours' then
    update public.repair_visit_records set outcome='repair_completed',note=concat_ws(E'\n',nullif(note,''),trim(p_completion_note)) where id=v_last_visit.id;
  else
    insert into public.repair_visit_records(repair_request_id,technician_id,service_base,outcome,note)
    values(p_request_id,auth.uid(),v_req.service_base,'repair_completed',trim(p_completion_note));
  end if;
  v_receipt:='HT-RCP-'||to_char(now() at time zone 'Asia/Kolkata','YYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
  update public.repair_requests set completion_checklist=p_checklist,completion_note=trim(p_completion_note),completion_receipt_code=v_receipt,status='completed',completed_at=now(),updated_at=now() where id=p_request_id;
  insert into public.operations_audit_log(actor_id,action,target_type,target_id,details)
  values(auth.uid(),'repair_job_completed','repair',p_request_id::text,jsonb_build_object('service_receipt',v_receipt));
  get diagnostics v_count=row_count; return v_count=1;
end; $$;
revoke all on function public.complete_repair_job(uuid,jsonb,text) from public,anon;
grant execute on function public.complete_repair_job(uuid,jsonb,text) to authenticated;

create table if not exists public.store_stock_counts (
  id uuid primary key default gen_random_uuid(),
  stock_id uuid not null references public.store_product_stock(id),
  expected_quantity integer not null check(expected_quantity>=0),
  counted_quantity integer not null check(counted_quantity>=0),
  variance integer generated always as (counted_quantity-expected_quantity) stored,
  note text not null default '' check(length(note)<=1000),
  recorded_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index if not exists store_stock_counts_stock_idx on public.store_stock_counts(stock_id,created_at desc);
alter table public.store_stock_counts enable row level security;
revoke all on public.store_stock_counts from anon,authenticated;
grant select on public.store_stock_counts to authenticated;
create policy "Admins read stock counts" on public.store_stock_counts for select to authenticated using(
  exists(select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin'))
);
create policy "Admins record stock counts" on public.store_stock_counts for insert to authenticated with check(
  recorded_by=(select auth.uid()) and exists(select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin'))
);
drop policy if exists "Admins record stock counts" on public.store_stock_counts;

create or replace function public.admin_record_stock_count(p_stock_id uuid,p_counted_quantity integer,p_note text default '')
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_stock public.store_product_stock%rowtype; v_id uuid;
begin
  if auth.uid() is null or not exists(select 1 from public.hashtag_admins a where a.user_id=auth.uid() and a.role in ('owner','admin')) then raise exception 'Administrator access required' using errcode='42501'; end if;
  if p_counted_quantity<0 or p_counted_quantity is null or length(coalesce(p_note,''))>1000 then raise exception 'Enter a valid physical count and note'; end if;
  select * into v_stock from public.store_product_stock where id=p_stock_id for update;
  if not found then raise exception 'Stock record not found'; end if;
  insert into public.store_stock_counts(stock_id,expected_quantity,counted_quantity,note,recorded_by)
  values(p_stock_id,v_stock.quantity,p_counted_quantity,trim(coalesce(p_note,'')),auth.uid()) returning id into v_id;
  update public.store_product_stock set quantity=p_counted_quantity,verified=false,verified_at=null,updated_by=auth.uid(),updated_at=now() where id=p_stock_id;
  insert into public.operations_audit_log(actor_id,action,target_type,target_id,details)
  values(auth.uid(),'stock_count_recorded','store_product_stock',p_stock_id::text,jsonb_build_object('expected',v_stock.quantity,'counted',p_counted_quantity,'variance',p_counted_quantity-v_stock.quantity,'note',trim(coalesce(p_note,''))));
  return v_id;
end; $$;
revoke all on function public.admin_record_stock_count(uuid,integer,text) from public,anon;
grant execute on function public.admin_record_stock_count(uuid,integer,text) to authenticated;

create table if not exists public.technician_commission_settlements (
  id uuid primary key default gen_random_uuid(),
  technician_id uuid not null references public.technician_profiles(user_id),
  period_start date not null,
  period_end date not null check(period_end>=period_start),
  amount numeric(10,2) not null check(amount>0),
  note text not null default '' check(length(note)<=1000),
  recorded_by uuid not null references auth.users(id),
  paid_at timestamptz not null default now()
);
create index if not exists technician_commission_settlements_owner_idx on public.technician_commission_settlements(technician_id,period_start desc,paid_at desc);
alter table public.technician_commission_settlements enable row level security;
revoke all on public.technician_commission_settlements from anon,authenticated;
grant select on public.technician_commission_settlements to authenticated;
create policy "Technicians and admins read commission settlements" on public.technician_commission_settlements for select to authenticated using(
  technician_id=(select auth.uid()) or exists(select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin'))
);
create policy "Admins record commission settlements" on public.technician_commission_settlements for insert to authenticated with check(
  recorded_by=(select auth.uid()) and exists(select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin'))
);
drop policy if exists "Admins record commission settlements" on public.technician_commission_settlements;

-- Prevent bypassing commission-adjustment validation and audit through direct table writes.
revoke insert on public.technician_commission_adjustments from authenticated;
drop policy if exists "Admins issue commission adjustments" on public.technician_commission_adjustments;

create or replace function public.admin_record_technician_settlement(p_technician_id uuid,p_period_start date,p_period_end date,p_amount numeric,p_note text default '')
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_due numeric; v_id uuid;
begin
  if auth.uid() is null or not exists(select 1 from public.hashtag_admins a where a.user_id=auth.uid() and a.role in ('owner','admin')) then raise exception 'Administrator access required' using errcode='42501'; end if;
  if p_period_start is null or p_period_end is null or p_period_end<p_period_start or p_amount is null or p_amount<=0 or length(coalesce(p_note,''))>1000 then raise exception 'Enter a valid settlement period, amount and note'; end if;
  if not exists(select 1 from public.technician_profiles where user_id=p_technician_id) then raise exception 'Technician profile not found'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_technician_id::text,0));
  if exists(select 1 from public.technician_commission_settlements s where s.technician_id=p_technician_id and daterange(s.period_start,s.period_end,'[]') && daterange(p_period_start,p_period_end,'[]') and (s.period_start<>p_period_start or s.period_end<>p_period_end)) then raise exception 'This payout period overlaps another settlement period. Use the same exact start and end dates for partial payouts.'; end if;
  select coalesce((select sum(p.commission_amount) from public.repair_payments p join public.repair_requests r on r.id=p.repair_request_id where r.assigned_technician_id=p_technician_id and p.recorded_at::date between p_period_start and p_period_end),0)
    +coalesce((select sum(a.amount) from public.technician_commission_adjustments a where a.technician_id=p_technician_id and a.period_start>=p_period_start and a.period_end<=p_period_end),0)
    -coalesce((select sum(s.amount) from public.technician_commission_settlements s where s.technician_id=p_technician_id and s.period_start=p_period_start and s.period_end=p_period_end),0)
  into v_due;
  if p_amount>v_due then raise exception 'Settlement exceeds the recorded balance due (%).',round(v_due,2); end if;
  insert into public.technician_commission_settlements(technician_id,period_start,period_end,amount,note,recorded_by)
  values(p_technician_id,p_period_start,p_period_end,p_amount,trim(coalesce(p_note,'')),auth.uid()) returning id into v_id;
  insert into public.operations_audit_log(actor_id,action,target_type,target_id,details)
  values(auth.uid(),'technician_commission_settlement','technician',p_technician_id::text,jsonb_build_object('amount',p_amount,'period_start',p_period_start,'period_end',p_period_end,'note',trim(coalesce(p_note,''))));
  return v_id;
end; $$;
revoke all on function public.admin_record_technician_settlement(uuid,date,date,numeric,text) from public,anon;
grant execute on function public.admin_record_technician_settlement(uuid,date,date,numeric,text) to authenticated;
