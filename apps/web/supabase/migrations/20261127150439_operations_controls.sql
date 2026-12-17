-- Operational controls for service capacity, estimates, stock, completion and audit.

-- Keep support cases replyable only while they are active.
drop policy if exists "Case participants add messages" on public.support_case_messages;
create policy "Case participants add messages" on public.support_case_messages for insert to authenticated
  with check (author_id=(select auth.uid()) and (
    (author_role='customer' and exists(select 1 from public.support_cases c where c.id=case_id and c.customer_id=(select auth.uid()) and c.status not in ('resolved','closed')))
    or (author_role='admin' and exists(select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin')))
  ));

-- Service capacity is controlled per launch base. A disabled or full base will reject new requests server-side.
create table if not exists public.service_base_capacity (
  service_base text primary key check(service_base in ('Hyderabad','Visakhapatnam')),
  accepting_repairs boolean not null default true,
  max_open_requests integer not null default 100 check(max_open_requests between 0 and 10000),
  admin_note text not null default '' check(length(admin_note)<=500),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.service_base_capacity(service_base) values('Hyderabad'),('Visakhapatnam') on conflict do nothing;
alter table public.service_base_capacity enable row level security;
revoke all on public.service_base_capacity from anon,authenticated;
grant select on public.service_base_capacity to authenticated;
grant insert,update on public.service_base_capacity to authenticated;
create policy "Admins manage service-base capacity" on public.service_base_capacity for all to authenticated
  using(exists(select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin')))
  with check(exists(select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin')));

create or replace function public.enforce_service_base_capacity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_capacity public.service_base_capacity%rowtype; v_open integer;
begin
  perform pg_advisory_xact_lock(hashtext(new.service_base));
  select * into v_capacity from public.service_base_capacity where service_base=new.service_base for share;
  if not found then raise exception 'This service base is not accepting requests yet' using errcode='P0001'; end if;
  if not v_capacity.accepting_repairs then raise exception 'Repair requests are temporarily paused for this service base. Please try again later.' using errcode='P0001'; end if;
  select count(*) into v_open from public.repair_requests r where r.service_base=new.service_base and r.status not in ('completed','cancelled');
  if v_open >= v_capacity.max_open_requests then raise exception 'This service base has reached its current repair capacity. Please try again later.' using errcode='P0001'; end if;
  return new;
end; $$;
revoke all on function public.enforce_service_base_capacity() from public,anon,authenticated;
drop trigger if exists enforce_service_base_capacity on public.repair_requests;
create trigger enforce_service_base_capacity before insert on public.repair_requests for each row execute function public.enforce_service_base_capacity();

-- Supplier and stock records are explicitly per city; this does not invent availability.
create table if not exists public.store_product_stock (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.store_products(id) on delete cascade,
  city text not null check(city in ('Hyderabad','Visakhapatnam')),
  supplier_name text not null default '' check(length(supplier_name)<=160),
  supplier_sku text not null default '' check(length(supplier_sku)<=100),
  quantity integer not null default 0 check(quantity>=0),
  low_stock_threshold integer not null default 1 check(low_stock_threshold>=0),
  lead_time_days integer check(lead_time_days is null or lead_time_days between 0 and 365),
  verified boolean not null default false,
  verified_at timestamptz,
  admin_note text not null default '' check(length(admin_note)<=1000),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique(product_id,city)
);
create index if not exists store_product_stock_city_idx on public.store_product_stock(city,verified,quantity);
alter table public.store_product_stock enable row level security;
revoke all on public.store_product_stock from anon,authenticated;
grant select,insert,update,delete on public.store_product_stock to authenticated;
create policy "Admins manage product stock and suppliers" on public.store_product_stock for all to authenticated
  using(exists(select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin')))
  with check(exists(select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin')));

alter table public.orders add column if not exists stock_verified boolean not null default false;
alter table public.orders add column if not exists stock_verified_at timestamptz;

-- Estimate line items stay customer-visible, while deadline enforcement happens in the database.
alter table public.repair_estimates add column if not exists line_items jsonb not null default '[]'::jsonb check(jsonb_typeof(line_items)='array');
alter table public.repair_estimates add column if not exists decision_due_at timestamptz not null default (now()+interval '72 hours');
alter table public.repair_estimates add column if not exists decision_reason text not null default '' check(length(decision_reason)<=1000);
grant select (line_items,decision_due_at,decision_reason) on public.repair_estimates to authenticated;

create or replace function public.submit_repair_estimate_v2(p_request_id uuid,p_fixed_price_id uuid,p_labor_amount numeric,p_parts_amount numeric,p_note text,p_reason text,p_line_items jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid:=auth.uid(); v_req public.repair_requests%rowtype; v_price public.repair_price_catalog%rowtype; v_labor numeric; v_parts numeric; v_total numeric; v_mode text; v_id uuid; v_lines jsonb:=coalesce(p_line_items,'[]'::jsonb);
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
  end if;
  update public.repair_estimates set status='superseded' where repair_request_id=p_request_id and status='awaiting_customer';
  insert into public.repair_estimates(repair_request_id,price_catalog_id,technician_id,pricing_mode,labor_amount,parts_amount,total_amount,note,line_items,decision_due_at,decision_reason)
  values(p_request_id,p_fixed_price_id,v_uid,v_mode,v_labor,v_parts,v_total,coalesce(p_note,''),v_lines,now()+interval '72 hours',coalesce(p_reason,'')) returning id into v_id;
  update public.repair_requests set status='awaiting_customer_approval',updated_at=now() where id=p_request_id;
  return v_id;
end; $$;
revoke all on function public.submit_repair_estimate_v2(uuid,uuid,numeric,numeric,text,text,jsonb) from public,anon;
grant execute on function public.submit_repair_estimate_v2(uuid,uuid,numeric,numeric,text,text,jsonb) to authenticated;

create or replace function public.respond_repair_estimate(p_estimate_id uuid,p_approved boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_req uuid; v_due timestamptz; v_count integer;
begin
  select e.repair_request_id,e.decision_due_at into v_req,v_due from public.repair_estimates e join public.repair_requests r on r.id=e.repair_request_id
  where e.id=p_estimate_id and r.customer_id=auth.uid() and e.status='awaiting_customer' for update of e,r;
  if not found then return false; end if;
  if v_due<now() then update public.repair_estimates set status='superseded',decided_at=now() where id=p_estimate_id; update public.repair_requests set status='estimate_declined',updated_at=now() where id=v_req; return false; end if;
  update public.repair_estimates set status=case when p_approved then 'approved' else 'declined' end,decided_at=now() where id=p_estimate_id;
  update public.repair_requests set status=case when p_approved then 'repair_in_progress' else 'estimate_declined' end,updated_at=now() where id=v_req;
  get diagnostics v_count=row_count; return v_count=1;
end; $$;
revoke all on function public.respond_repair_estimate(uuid,boolean) from public,anon;
grant execute on function public.respond_repair_estimate(uuid,boolean) to authenticated;

-- Required structured steps and technician-uploaded completion evidence before completion.
alter table public.repair_requests add column if not exists completion_checklist jsonb not null default '{}'::jsonb check(jsonb_typeof(completion_checklist)='object');
alter table public.repair_requests add column if not exists completion_note text not null default '' check(length(completion_note)<=1200);

create or replace function public.complete_repair_job(p_request_id uuid,p_checklist jsonb,p_completion_note text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_req public.repair_requests%rowtype; v_count integer;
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
  update public.repair_requests set completion_checklist=p_checklist,completion_note=trim(p_completion_note),status='completed',completed_at=now(),updated_at=now() where id=p_request_id;
  get diagnostics v_count=row_count; return v_count=1;
end; $$;
revoke all on function public.complete_repair_job(uuid,jsonb,text) from public,anon;
grant execute on function public.complete_repair_job(uuid,jsonb,text) to authenticated;

create table if not exists public.repair_part_usage (
  id uuid primary key default gen_random_uuid(),
  repair_request_id uuid not null references public.repair_requests(id) on delete cascade,
  inventory_id uuid not null references public.repair_parts_inventory(id),
  technician_id uuid not null references public.technician_profiles(user_id),
  quantity integer not null check(quantity>0),
  created_at timestamptz not null default now()
);
create index if not exists repair_part_usage_request_idx on public.repair_part_usage(repair_request_id,created_at);
alter table public.repair_part_usage enable row level security;
revoke all on public.repair_part_usage from anon,authenticated;
grant select,insert on public.repair_part_usage to authenticated;
create policy "Assigned technicians and admins read part usage" on public.repair_part_usage for select to authenticated using(
  technician_id=(select auth.uid()) or exists(select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin'))
);

create or replace function public.record_repair_part_usage(p_request_id uuid,p_inventory_id uuid,p_quantity integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_req public.repair_requests%rowtype; v_inv public.repair_parts_inventory%rowtype;
begin
  select * into v_req from public.repair_requests where id=p_request_id and assigned_technician_id=auth.uid() for update;
  if not found or v_req.status<>'repair_in_progress' then raise exception 'Parts can be recorded only for your approved repair in progress'; end if;
  if not exists(select 1 from public.repair_estimates e where e.repair_request_id=p_request_id and e.status='approved') then raise exception 'Wait for customer estimate approval'; end if;
  select * into v_inv from public.repair_parts_inventory where id=p_inventory_id and service_base=v_req.service_base for update;
  if not found or p_quantity is null or p_quantity<1 then raise exception 'Choose an inventory item and positive quantity'; end if;
  if v_inv.quantity<p_quantity then raise exception 'Not enough available stock at this base'; end if;
  update public.repair_parts_inventory set quantity=quantity-p_quantity,updated_by=auth.uid(),updated_at=now() where id=p_inventory_id;
  insert into public.repair_part_usage(repair_request_id,inventory_id,technician_id,quantity) values(p_request_id,p_inventory_id,auth.uid(),p_quantity);
  return true;
end; $$;
revoke all on function public.record_repair_part_usage(uuid,uuid,integer) from public,anon;
grant execute on function public.record_repair_part_usage(uuid,uuid,integer) to authenticated;

-- Business-sensitive edits and address release/assignment are recorded with the authenticated actor.
alter table public.store_admin_audit drop constraint if exists store_admin_audit_action_check;
alter table public.store_admin_audit add constraint store_admin_audit_action_check check(action in ('product_created','product_updated','product_archived','order_updated','order_archived','order_restored','order_address_viewed'));

create or replace function public.audit_operational_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_action text; v_type text; v_id text; v_details jsonb:='{}'::jsonb;
begin
  v_type:=tg_table_name;
  if tg_table_name='orders' then
    v_id:=coalesce(new.id,old.id)::text;
    if tg_op='INSERT' then v_action:='order_created'; v_details:=jsonb_build_object('order_number',new.order_number,'status',new.order_status);
    elsif new.order_status is distinct from old.order_status then v_action:='order_status_changed'; v_details:=jsonb_build_object('from',old.order_status,'to',new.order_status);
    elsif new.confirmed_total is distinct from old.confirmed_total or new.confirmed_tax is distinct from old.confirmed_tax or new.delivery_charge is distinct from old.delivery_charge then v_action:='order_quote_changed'; v_details:=jsonb_build_object('order_number',new.order_number);
    elsif new.payment_status is distinct from old.payment_status then v_action:='order_payment_changed'; v_details:=jsonb_build_object('status',new.payment_status);
    else return new; end if;
  elsif tg_table_name='repair_requests' then
    v_id:=coalesce(new.id,old.id)::text;
    if tg_op='INSERT' then v_action:='repair_request_created'; v_details:=jsonb_build_object('ticket',new.ticket_number,'base',new.service_base);
    elsif new.assigned_technician_id is distinct from old.assigned_technician_id then v_action:='repair_assignment_or_address_access'; v_details:=jsonb_build_object('ticket',new.ticket_number,'assigned_technician_id',new.assigned_technician_id);
    elsif new.status is distinct from old.status then v_action:='repair_status_changed'; v_details:=jsonb_build_object('ticket',new.ticket_number,'from',old.status,'to',new.status);
    else return new; end if;
  elsif tg_table_name='store_products' then
    v_id:=coalesce(new.id,old.id)::text; v_action:=case when tg_op='INSERT' then 'catalog_product_created' else 'catalog_product_changed' end;
    v_details:=jsonb_build_object('slug',coalesce(new.slug,old.slug),'price',coalesce(new.price,old.price),'active',coalesce(new.is_active,old.is_active));
  elsif tg_table_name='store_product_stock' then
    v_id:=coalesce(new.id,old.id)::text; v_action:='product_stock_supplier_changed'; v_details:=jsonb_build_object('product_id',coalesce(new.product_id,old.product_id),'city',coalesce(new.city,old.city),'verified',coalesce(new.verified,old.verified),'quantity',coalesce(new.quantity,old.quantity));
  elsif tg_table_name='service_base_capacity' then
    v_id:=coalesce(new.service_base,old.service_base); v_action:='service_base_capacity_changed'; v_details:=jsonb_build_object('accepting_repairs',coalesce(new.accepting_repairs,old.accepting_repairs),'max_open_requests',coalesce(new.max_open_requests,old.max_open_requests));
  else return coalesce(new,old); end if;
  insert into public.operations_audit_log(actor_id,action,target_type,target_id,details) values(auth.uid(),v_action,v_type,v_id,v_details);
  return new;
end; $$;
revoke all on function public.audit_operational_change() from public,anon,authenticated;
drop trigger if exists audit_order_operations on public.orders;
create trigger audit_order_operations after insert or update on public.orders for each row execute function public.audit_operational_change();
drop trigger if exists audit_repair_operations on public.repair_requests;
create trigger audit_repair_operations after insert or update on public.repair_requests for each row execute function public.audit_operational_change();
drop trigger if exists audit_catalog_operations on public.store_products;
create trigger audit_catalog_operations after insert or update on public.store_products for each row execute function public.audit_operational_change();
drop trigger if exists audit_stock_operations on public.store_product_stock;
create trigger audit_stock_operations after insert or update on public.store_product_stock for each row execute function public.audit_operational_change();
drop trigger if exists audit_capacity_operations on public.service_base_capacity;
create trigger audit_capacity_operations after insert or update on public.service_base_capacity for each row execute function public.audit_operational_change();

-- The quote/stock check runs in the same database transaction as an order-stage update.
revoke execute on function public.admin_update_order_details(uuid,text,numeric,numeric,numeric,boolean,text,jsonb,text) from public,anon,authenticated;
create or replace function public.admin_update_order_details_v2(
  p_order_id uuid,p_new_status text,p_confirmed_total numeric,p_confirmed_tax numeric,p_delivery_charge numeric,
  p_mark_paid boolean,p_payment_method text,p_shipping_address jsonb,p_customer_note text
) returns void language plpgsql security definer set search_path = '' as $$
declare v_order public.orders%rowtype; v_item jsonb; v_product public.store_products%rowtype; v_stock public.store_product_stock%rowtype; v_city text;
begin
  if auth.uid() is null or not exists(select 1 from public.hashtag_admins a where a.user_id=auth.uid() and a.role in ('owner','admin')) then raise exception 'Administrator access required' using errcode='42501'; end if;
  if p_new_status not in ('received','confirmed','packed','out_for_delivery','delivered','cancelled') then raise exception 'Invalid order status' using errcode='22023'; end if;
  if p_payment_method not in ('upi_on_delivery','cash_on_delivery') then raise exception 'Invalid payment method' using errcode='22023'; end if;
  if p_confirmed_total is not null and p_confirmed_total<=0 then raise exception 'Item subtotal must be greater than zero' using errcode='22023'; end if;
  if p_confirmed_tax is not null and p_confirmed_tax<0 then raise exception 'Tax rate cannot be negative' using errcode='22023'; end if;
  if p_delivery_charge is not null and p_delivery_charge<0 then raise exception 'Delivery charge cannot be negative' using errcode='22023'; end if;
  if p_mark_paid and p_new_status<>'delivered' then raise exception 'Payment can only be recorded when the order is delivered' using errcode='22023'; end if;
  if jsonb_typeof(p_shipping_address)<>'object' or coalesce(length(trim(p_shipping_address->>'recipient_name')),0)<2 or coalesce(length(trim(p_shipping_address->>'phone')),0)<8 or coalesce(length(trim(p_shipping_address->>'address_line1')),0)<5 or coalesce(p_shipping_address->>'postal_code','') !~ '^[0-9]{6}$' or not ((p_shipping_address->>'city'='Hyderabad' and p_shipping_address->>'state'='Telangana') or (p_shipping_address->>'city'='Visakhapatnam' and p_shipping_address->>'state'='Andhra Pradesh')) then raise exception 'Enter a valid delivery address in a supported city' using errcode='22023'; end if;
  if length(coalesce(p_customer_note,''))>1200 then raise exception 'Customer note is too long' using errcode='22023'; end if;
  select * into v_order from public.orders where id=p_order_id and archived_at is null for update;
  if not found then raise exception 'Active order not found' using errcode='P0002'; end if;
  if p_new_status in ('confirmed','packed','out_for_delivery','delivered') and (coalesce(p_confirmed_total,v_order.confirmed_total) is null or coalesce(p_confirmed_tax,v_order.confirmed_tax) is null or coalesce(p_delivery_charge,v_order.delivery_charge) is null) then raise exception 'Enter item subtotal, tax and delivery charge before confirming the order' using errcode='22023'; end if;
  if p_new_status='confirmed' and v_order.order_status='received' then
    v_city:=p_shipping_address->>'city';
    if jsonb_array_length(v_order.items)=0 then raise exception 'This order has no items to verify'; end if;
    for v_item in select value from jsonb_array_elements(v_order.items) loop
      select * into v_product from public.store_products p where p.catalog_key=v_item->>'product_id' or p.slug=v_item->>'product_id' or p.id::text=v_item->>'product_id' limit 1;
      if not found then raise exception 'A product in this order is no longer in the verified catalog. Review stock before confirming.'; end if;
      select * into v_stock from public.store_product_stock s where s.product_id=v_product.id and s.city=v_city and s.verified for update;
      if not found then raise exception 'Stock is not verified for % in %. Update Stock & suppliers before confirming.',v_product.name,v_city; end if;
      if v_stock.quantity<coalesce((v_item->>'quantity')::integer,1) then raise exception 'Insufficient verified stock for % in %.',v_product.name,v_city; end if;
      update public.store_product_stock set quantity=quantity-coalesce((v_item->>'quantity')::integer,1),updated_by=auth.uid(),updated_at=now() where id=v_stock.id;
    end loop;
  elsif p_new_status in ('packed','out_for_delivery','delivered') and not v_order.stock_verified then
    raise exception 'This order has no verified stock reservation. Review stock before advancing it.';
  elsif p_new_status='cancelled' and v_order.stock_verified and v_order.order_status in ('confirmed','packed','out_for_delivery') then
    v_city:=coalesce(v_order.shipping_address->>'city',p_shipping_address->>'city');
    for v_item in select value from jsonb_array_elements(v_order.items) loop
      select * into v_product from public.store_products p where p.catalog_key=v_item->>'product_id' or p.slug=v_item->>'product_id' or p.id::text=v_item->>'product_id' limit 1;
      if found then update public.store_product_stock set quantity=quantity+coalesce((v_item->>'quantity')::integer,1),updated_by=auth.uid(),updated_at=now() where product_id=v_product.id and city=v_city; end if;
    end loop;
  end if;
  if v_order.order_status in ('delivered','cancelled') and p_new_status<>v_order.order_status then raise exception 'Delivered or cancelled orders cannot be reopened'; end if;
  if v_order.order_status='received' and p_new_status in ('packed','out_for_delivery','delivered') then raise exception 'Confirm the order and quote before packing'; end if;
  if v_order.order_status='confirmed' and p_new_status in ('out_for_delivery','delivered') then raise exception 'Mark the order packed before dispatch'; end if;
  if v_order.order_status='packed' and p_new_status='delivered' then raise exception 'Mark the order out for delivery before delivery completion'; end if;
  update public.orders set order_status=p_new_status,confirmed_total=coalesce(p_confirmed_total,confirmed_total),confirmed_tax=coalesce(p_confirmed_tax,confirmed_tax),delivery_charge=coalesce(p_delivery_charge,delivery_charge),payment_method=p_payment_method,shipping_address=p_shipping_address,customer_note=coalesce(p_customer_note,''),payment_status=case when p_mark_paid then 'paid' else payment_status end,paid_at=case when p_mark_paid then coalesce(paid_at,now()) else paid_at end,stock_verified=(p_new_status in ('confirmed','packed','out_for_delivery','delivered')),stock_verified_at=case when p_new_status in ('confirmed','packed','out_for_delivery','delivered') then coalesce(stock_verified_at,now()) else null end,updated_at=now() where id=p_order_id;
  insert into public.store_admin_audit(actor_id,action,target_type,target_id,details) values(auth.uid(),'order_updated','order',p_order_id,jsonb_build_object('status',p_new_status,'payment_method',p_payment_method,'stock_verified',p_new_status in ('confirmed','packed','out_for_delivery','delivered')));
end; $$;
revoke all on function public.admin_update_order_details_v2(uuid,text,numeric,numeric,numeric,boolean,text,jsonb,text) from public,anon;
grant execute on function public.admin_update_order_details_v2(uuid,text,numeric,numeric,numeric,boolean,text,jsonb,text) to authenticated;
