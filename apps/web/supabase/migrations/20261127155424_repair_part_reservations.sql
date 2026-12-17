-- Reserve tracked repair parts when the customer approves an estimate.
-- Inventory quantity remains physical on-hand; active reservations reduce availability.

create table if not exists public.repair_part_reservations (
  id uuid primary key default gen_random_uuid(),
  repair_request_id uuid not null references public.repair_requests(id) on delete cascade,
  estimate_id uuid not null references public.repair_estimates(id) on delete cascade,
  inventory_id uuid not null references public.repair_parts_inventory(id),
  technician_id uuid not null references public.technician_profiles(user_id),
  part_name text not null,
  reserved_quantity integer not null check(reserved_quantity > 0),
  used_quantity integer not null default 0 check(used_quantity >= 0),
  status text not null check(status in ('reserved','used','released','shortage')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(estimate_id,inventory_id)
);
create index if not exists repair_part_reservations_request_idx on public.repair_part_reservations(repair_request_id,status);
create index if not exists repair_part_reservations_inventory_idx on public.repair_part_reservations(inventory_id,status);
alter table public.repair_part_reservations enable row level security;
revoke all on public.repair_part_reservations from anon,authenticated;
grant select on public.repair_part_reservations to authenticated;
create policy "Assigned technicians and admins read repair reservations" on public.repair_part_reservations for select to authenticated using(
  technician_id=(select auth.uid()) or exists(select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin'))
);

create or replace function public.list_available_repair_parts()
returns table(id uuid,sku text,part_name text,quantity integer,available_quantity integer,low_stock_threshold integer,service_base text)
language plpgsql security definer set search_path = '' as $$
declare v_base text;
begin
  select tp.service_base into v_base from public.technician_profiles tp where tp.user_id=auth.uid() and tp.is_active;
  if v_base is null then raise exception 'Active technician access is required'; end if;
  return query select p.id,p.sku,p.part_name,p.quantity,
    greatest(p.quantity-coalesce(sum(r.reserved_quantity) filter(where r.status='reserved'),0),0)::integer,
    p.low_stock_threshold,p.service_base
  from public.repair_parts_inventory p left join public.repair_part_reservations r on r.inventory_id=p.id
  where p.service_base=v_base group by p.id,p.sku,p.part_name,p.quantity,p.low_stock_threshold,p.service_base order by p.part_name;
end;
$$;
revoke all on function public.list_available_repair_parts() from public,anon;
grant execute on function public.list_available_repair_parts() to authenticated;

create or replace function public.reserve_approved_repair_parts(p_request_id uuid,p_estimate_id uuid,p_technician_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_req public.repair_requests%rowtype;
  v_est public.repair_estimates%rowtype;
  v_part record;
  v_stock public.repair_parts_inventory%rowtype;
  v_available integer;
  v_shortage boolean := false;
  v_status text;
begin
  select * into v_req from public.repair_requests where id=p_request_id and assigned_technician_id=p_technician_id for update;
  select * into v_est from public.repair_estimates where id=p_estimate_id and repair_request_id=p_request_id and technician_id=p_technician_id and status='approved';
  if not found or v_req.id is null then raise exception 'Approved estimate or assigned job not found'; end if;

  for v_part in
    select (line->>'inventory_id')::uuid as inventory_id,
      sum((line->>'quantity')::integer)::integer as quantity,
      max(coalesce(line->>'description','Tracked part')) as part_name
    from jsonb_array_elements(v_est.line_items) line
    where line->>'type'='part' and nullif(line->>'inventory_id','') is not null
    group by (line->>'inventory_id')::uuid
    order by (line->>'inventory_id')::uuid
  loop
    select * into v_stock from public.repair_parts_inventory where id=v_part.inventory_id and service_base=v_req.service_base for update;
    if not found then raise exception 'A quoted inventory part is no longer available at this service base. Ask for a revised estimate.'; end if;
    select v_stock.quantity - coalesce(sum(r.reserved_quantity),0) into v_available
    from public.repair_part_reservations r
    where r.inventory_id=v_stock.id and r.status='reserved';
    if v_available >= v_part.quantity then v_status := 'reserved'; else v_status := 'shortage'; v_shortage := true; end if;
    insert into public.repair_part_reservations(repair_request_id,estimate_id,inventory_id,technician_id,part_name,reserved_quantity,status)
    values(p_request_id,p_estimate_id,v_stock.id,p_technician_id,v_stock.part_name,v_part.quantity,v_status)
    on conflict(estimate_id,inventory_id) do update set reserved_quantity=excluded.reserved_quantity,status=excluded.status,updated_at=now();
    insert into public.operations_audit_log(actor_id,action,target_type,target_id,details)
    values(p_technician_id,case when v_status='reserved' then 'repair_part_reserved' else 'repair_part_shortage' end,'repair',p_request_id::text,
      jsonb_build_object('inventory_id',v_stock.id,'part_name',v_stock.part_name,'quantity',v_part.quantity,'available',greatest(v_available,0)));
  end loop;

  update public.repair_requests set status=case when v_shortage then 'needs_coordinator' else 'repair_in_progress' end,updated_at=now()
    where id=p_request_id and assigned_technician_id=p_technician_id;
  return not v_shortage;
end;
$$;
revoke all on function public.reserve_approved_repair_parts(uuid,uuid,uuid) from public,anon,authenticated;

create or replace function public.submit_repair_estimate_v2(p_request_id uuid,p_fixed_price_id uuid,p_labor_amount numeric,p_parts_amount numeric,p_note text,p_reason text,p_line_items jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid:=auth.uid(); v_req public.repair_requests%rowtype; v_price public.repair_price_catalog%rowtype;
  v_labor numeric; v_parts numeric; v_total numeric; v_mode text; v_id uuid; v_lines jsonb:=coalesce(p_line_items,'[]'::jsonb); v_item record;
begin
  select * into v_req from public.repair_requests r where r.id=p_request_id and r.assigned_technician_id=v_uid for update;
  if not found or v_req.status not in ('inspected','estimate_declined') then raise exception 'Inspect the laptop or revise a declined estimate before quoting'; end if;
  if jsonb_typeof(v_lines)<>'array' or jsonb_array_length(v_lines)>20 then raise exception 'Estimate must contain valid itemized labour or parts'; end if;
  if p_fixed_price_id is not null then
    select * into v_price from public.repair_price_catalog c where c.id=p_fixed_price_id and c.active and c.service_base=v_req.service_base and c.issue_type=v_req.issue_type;
    if not found then raise exception 'That fixed price is unavailable for this request'; end if;
    v_labor:=v_price.fixed_amount; v_parts:=0; v_total:=v_price.fixed_amount; v_mode:='fixed';
    v_lines:=jsonb_build_array(jsonb_build_object('type','service','description',v_price.label,'reason',coalesce(p_reason,''),'amount',v_price.fixed_amount));
  else
    v_labor:=coalesce(p_labor_amount,0); v_parts:=coalesce(p_parts_amount,0); v_total:=v_labor+v_parts; v_mode:='custom';
    if v_labor<0 or v_parts<0 or v_total<=0 then raise exception 'Enter valid positive labour and parts costs'; end if;
    if jsonb_array_length(v_lines)=0 then raise exception 'Add at least one item explaining the labour or parts charge'; end if;
    if exists(select 1 from jsonb_array_elements(v_lines) x where coalesce(length(trim(x->>'description')),0)<3 or coalesce(length(trim(x->>'reason')),0)<3 or coalesce(case when coalesce(x->>'amount','') ~ '^[0-9]+(\.[0-9]{1,2})?$' then (x->>'amount')::numeric else 0 end,0)<=0) then raise exception 'Each estimate item needs a description, reason and positive amount'; end if;
    if abs((select coalesce(sum((x->>'amount')::numeric),0) from jsonb_array_elements(v_lines) x)-v_total)>0.01 then raise exception 'Itemized estimate amounts must equal labour plus parts'; end if;
    if exists(select 1 from jsonb_array_elements(v_lines) x where x->>'type'='part' and nullif(x->>'inventory_id','') is not null and
      ((x->>'inventory_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or coalesce(x->>'quantity','') !~ '^[1-9][0-9]*$')) then
      raise exception 'Tracked parts require a valid stock item and positive quantity';
    end if;
    for v_item in select (x->>'inventory_id')::uuid as inventory_id from jsonb_array_elements(v_lines) x where x->>'type'='part' and nullif(x->>'inventory_id','') is not null loop
      if not exists(select 1 from public.repair_parts_inventory p where p.id=v_item.inventory_id and p.service_base=v_req.service_base) then raise exception 'Choose a tracked part at your service base'; end if;
    end loop;
  end if;
  update public.repair_estimates set status='superseded' where repair_request_id=p_request_id and status='awaiting_customer';
  insert into public.repair_estimates(repair_request_id,price_catalog_id,technician_id,pricing_mode,labor_amount,parts_amount,total_amount,note,line_items,decision_due_at,decision_reason)
  values(p_request_id,p_fixed_price_id,v_uid,v_mode,v_labor,v_parts,v_total,coalesce(p_note,''),v_lines,now()+interval '72 hours',coalesce(p_reason,'')) returning id into v_id;
  update public.repair_requests set status='awaiting_customer_approval',updated_at=now() where id=p_request_id;
  return v_id;
end;
$$;
revoke all on function public.submit_repair_estimate_v2(uuid,uuid,numeric,numeric,text,text,jsonb) from public,anon;
grant execute on function public.submit_repair_estimate_v2(uuid,uuid,numeric,numeric,text,text,jsonb) to authenticated;

create or replace function public.respond_repair_estimate(p_estimate_id uuid,p_approved boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_req uuid; v_due timestamptz; v_technician uuid; v_count integer;
begin
  select e.repair_request_id,e.decision_due_at,e.technician_id into v_req,v_due,v_technician
    from public.repair_estimates e join public.repair_requests r on r.id=e.repair_request_id
    where e.id=p_estimate_id and r.customer_id=auth.uid() and e.status='awaiting_customer' for update of e,r;
  if not found then return false; end if;
  if v_due<now() then
    update public.repair_estimates set status='superseded',decided_at=now() where id=p_estimate_id;
    update public.repair_requests set status='estimate_declined',updated_at=now() where id=v_req;
    return false;
  end if;
  update public.repair_estimates set status=case when p_approved then 'approved' else 'declined' end,decided_at=now() where id=p_estimate_id;
  if p_approved then
    perform public.reserve_approved_repair_parts(v_req,p_estimate_id,v_technician);
  else
    update public.repair_requests set status='estimate_declined',updated_at=now() where id=v_req;
  end if;
  get diagnostics v_count=row_count;
  return true;
end;
$$;
revoke all on function public.respond_repair_estimate(uuid,boolean) from public,anon;
grant execute on function public.respond_repair_estimate(uuid,boolean) to authenticated;

create or replace function public.notify_repair_estimate_customer()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_customer_id uuid;
  v_ticket_number text;
  v_event text;
  v_title text;
  v_message text;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'awaiting_customer' then return new; end if;
    v_event := 'repair_estimate';
    v_title := 'Repair estimate ready';
    v_message := 'An itemized estimate of ₹' || to_char(new.total_amount, 'FM99,99,99,990.00') ||
      ' is ready for review. Please respond by ' || to_char(new.decision_due_at at time zone 'Asia/Kolkata', 'DD Mon YYYY, HH12:MI AM') || ' IST.';
  elsif new.status is distinct from old.status and new.status in ('approved','declined','expired') then
    v_event := 'repair_estimate_' || new.status;
    v_title := case new.status when 'approved' then 'Estimate approved' when 'declined' then 'Estimate declined' else 'Estimate decision window ended' end;
    v_message := case new.status
      when 'approved' then 'Your approval is recorded. HASHTAG will confirm parts availability before repair work starts.'
      when 'declined' then 'Your estimate decision is recorded. Contact HASHTAG support if you need a revised quote.'
      else 'This estimate is no longer waiting for a decision. Contact HASHTAG support if you still want service.'
    end;
  else
    return new;
  end if;

  select r.customer_id, r.ticket_number into v_customer_id, v_ticket_number
  from public.repair_requests r where r.id = new.repair_request_id;
  if v_customer_id is null then return new; end if;
  v_message := v_message || ' Repair ' || v_ticket_number || '.';
  insert into public.user_notifications(user_id,event_type,title,message,href,entity_type,entity_id)
  values (v_customer_id,v_event,v_title,v_message,'/account.html#account-repairs','repair',new.repair_request_id);
  return new;
end;
$$;
revoke all on function public.notify_repair_estimate_customer() from public, anon, authenticated;

create or replace function public.retry_repair_part_reservations(p_request_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_uid uuid:=auth.uid(); v_req public.repair_requests%rowtype; v_est public.repair_estimates%rowtype; v_row public.repair_part_reservations%rowtype; v_stock public.repair_parts_inventory%rowtype; v_available integer; v_remaining boolean:=false;
begin
  select * into v_req from public.repair_requests where id=p_request_id and assigned_technician_id=v_uid for update;
  if not found or v_req.status not in ('needs_coordinator','repair_in_progress') then raise exception 'Only your approved job can retry a part reservation'; end if;
  select * into v_est from public.repair_estimates where repair_request_id=p_request_id and status='approved' order by decided_at desc limit 1;
  if not found then raise exception 'Customer approval is required before reserving repair parts'; end if;
  for v_row in select * from public.repair_part_reservations where repair_request_id=p_request_id and estimate_id=v_est.id and status='shortage' order by inventory_id for update loop
    select * into v_stock from public.repair_parts_inventory where id=v_row.inventory_id and service_base=v_req.service_base for update;
    if found then
      select v_stock.quantity-coalesce(sum(r.reserved_quantity),0) into v_available from public.repair_part_reservations r where r.inventory_id=v_stock.id and r.status='reserved';
      if v_available>=v_row.reserved_quantity then update public.repair_part_reservations set status='reserved',updated_at=now() where id=v_row.id; end if;
    end if;
  end loop;
  select exists(select 1 from public.repair_part_reservations where repair_request_id=p_request_id and estimate_id=v_est.id and status='shortage') into v_remaining;
  if v_remaining then update public.repair_requests set status='needs_coordinator',updated_at=now() where id=p_request_id; return false; end if;
  update public.repair_requests set status='repair_in_progress',updated_at=now() where id=p_request_id;
  insert into public.operations_audit_log(actor_id,action,target_type,target_id,details) values(v_uid,'repair_part_reservations_retried','repair',p_request_id::text,'{}'::jsonb);
  return true;
end;
$$;
revoke all on function public.retry_repair_part_reservations(uuid) from public,anon;
grant execute on function public.retry_repair_part_reservations(uuid) to authenticated;

create or replace function public.record_repair_part_usage(p_request_id uuid,p_inventory_id uuid,p_quantity integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_req public.repair_requests%rowtype; v_inv public.repair_parts_inventory%rowtype; v_res public.repair_part_reservations%rowtype; v_reserved integer;
begin
  select * into v_req from public.repair_requests where id=p_request_id and assigned_technician_id=auth.uid() for update;
  if not found or v_req.status<>'repair_in_progress' then raise exception 'Parts can be recorded only for your approved repair in progress'; end if;
  if not exists(select 1 from public.repair_estimates e where e.repair_request_id=p_request_id and e.status='approved') then raise exception 'Wait for customer estimate approval'; end if;
  if p_quantity is null or p_quantity<1 then raise exception 'Choose a positive part quantity'; end if;
  select * into v_inv from public.repair_parts_inventory where id=p_inventory_id and service_base=v_req.service_base for update;
  if not found then raise exception 'Choose an inventory item at your service base'; end if;
  select * into v_res from public.repair_part_reservations where repair_request_id=p_request_id and inventory_id=p_inventory_id and status='reserved' order by created_at desc limit 1 for update;
  if found then
    if p_quantity>v_res.reserved_quantity then raise exception 'Usage cannot exceed the quantity reserved for this repair'; end if;
    update public.repair_parts_inventory set quantity=quantity-p_quantity,updated_by=auth.uid(),updated_at=now() where id=p_inventory_id and quantity>=p_quantity;
    if not found then raise exception 'The recorded stock is lower than the part reservation. Ask admin to reconcile inventory.'; end if;
    update public.repair_part_reservations set status='used',used_quantity=p_quantity,updated_at=now() where id=v_res.id;
  else
    select v_inv.quantity-coalesce(sum(r.reserved_quantity),0) into v_reserved from public.repair_part_reservations r where r.inventory_id=p_inventory_id and r.status='reserved';
    if v_reserved<p_quantity then raise exception 'Not enough unreserved stock at this base'; end if;
    update public.repair_parts_inventory set quantity=quantity-p_quantity,updated_by=auth.uid(),updated_at=now() where id=p_inventory_id;
  end if;
  insert into public.repair_part_usage(repair_request_id,inventory_id,technician_id,quantity) values(p_request_id,p_inventory_id,auth.uid(),p_quantity);
  return true;
end;
$$;
revoke all on function public.record_repair_part_usage(uuid,uuid,integer) from public,anon;
grant execute on function public.record_repair_part_usage(uuid,uuid,integer) to authenticated;

create or replace function public.complete_repair_job(p_request_id uuid,p_checklist jsonb,p_completion_note text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_req public.repair_requests%rowtype; v_count integer; v_receipt text; v_last_visit public.repair_visit_records%rowtype;
begin
  select * into v_req from public.repair_requests where id=p_request_id and assigned_technician_id=auth.uid() for update;
  if not found or v_req.status<>'repair_in_progress' then raise exception 'Only the assigned technician can complete an approved repair'; end if;
  if exists(select 1 from public.repair_part_reservations where repair_request_id=p_request_id and status in ('reserved','shortage')) then raise exception 'Resolve every reserved or unavailable part before completing this repair'; end if;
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
    insert into public.repair_visit_records(repair_request_id,technician_id,service_base,outcome,note) values(p_request_id,auth.uid(),v_req.service_base,'repair_completed',trim(p_completion_note));
  end if;
  v_receipt:='HT-RCP-'||to_char(now() at time zone 'Asia/Kolkata','YYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
  update public.repair_requests set completion_checklist=p_checklist,completion_note=trim(p_completion_note),completion_receipt_code=v_receipt,status='completed',completed_at=now(),updated_at=now() where id=p_request_id;
  insert into public.operations_audit_log(actor_id,action,target_type,target_id,details) values(auth.uid(),'repair_job_completed','repair',p_request_id::text,jsonb_build_object('service_receipt',v_receipt));
  get diagnostics v_count=row_count; return v_count=1;
end;
$$;
revoke all on function public.complete_repair_job(uuid,jsonb,text) from public,anon;
grant execute on function public.complete_repair_job(uuid,jsonb,text) to authenticated;

create or replace function public.release_repair_parts_on_cancel()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status='cancelled' and old.status is distinct from new.status then
    update public.repair_part_reservations set status='released',updated_at=now()
      where repair_request_id=new.id and status='reserved';
    insert into public.operations_audit_log(actor_id,action,target_type,target_id,details)
      values(coalesce(auth.uid(),new.assigned_technician_id,new.customer_id),'repair_part_reservations_released','repair',new.id::text,'{}'::jsonb);
  end if;
  return new;
end;
$$;
revoke all on function public.release_repair_parts_on_cancel() from public,anon,authenticated;
drop trigger if exists repair_part_reservations_release on public.repair_requests;
create trigger repair_part_reservations_release after update of status on public.repair_requests
  for each row execute function public.release_repair_parts_on_cancel();
