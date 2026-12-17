-- Customer notifications, support cases, delivered-device registration and PIN coverage.
-- The frontend may read customer-owned records only; staff actions remain admin-gated.

create table if not exists public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null check (event_type in (
    'order_received','order_status','order_quote','order_payment',
    'repair_received','repair_status','repair_visit','support_reply','support_status'
  )),
  title text not null check (length(trim(title)) between 1 and 120),
  message text not null check (length(trim(message)) between 1 and 500),
  href text not null check (left(href, 1) = '/'),
  entity_type text not null check (entity_type in ('order','repair','support')),
  entity_id uuid not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists user_notifications_user_created_idx on public.user_notifications(user_id, created_at desc);
alter table public.user_notifications enable row level security;
revoke all on public.user_notifications from anon, authenticated;
grant select on public.user_notifications to authenticated;
grant update (is_read) on public.user_notifications to authenticated;
drop policy if exists "Customers read their notifications" on public.user_notifications;
create policy "Customers read their notifications" on public.user_notifications for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists "Customers mark their notifications read" on public.user_notifications;
create policy "Customers mark their notifications read" on public.user_notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create or replace function public.notify_order_customer()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_type text; v_title text; v_message text;
begin
  if tg_op = 'INSERT' then
    v_type := 'order_received'; v_title := 'Order request received';
    v_message := 'Your order request ' || new.order_number || ' is in the HASHTAG team’s queue.';
  elsif new.order_status is distinct from old.order_status then
    v_type := 'order_status'; v_title := 'Order status updated';
    v_message := 'Order ' || new.order_number || ' is now ' || replace(new.order_status, '_', '.') || '.';
  elsif (new.confirmed_total is distinct from old.confirmed_total or new.confirmed_tax is distinct from old.confirmed_tax or new.delivery_charge is distinct from old.delivery_charge)
    and new.confirmed_total is not null and new.confirmed_tax is not null and new.delivery_charge is not null then
    v_type := 'order_quote'; v_title := 'Your order quote is ready';
    v_message := 'HASHTAG updated the item subtotal, tax and delivery charge for ' || new.order_number || '. Review the total in your account.';
  elsif new.payment_status is distinct from old.payment_status and new.payment_status = 'paid' then
    v_type := 'order_payment'; v_title := 'Payment recorded';
    v_message := 'Payment for order ' || new.order_number || ' was marked as collected.';
  else return new;
  end if;
  insert into public.user_notifications(user_id,event_type,title,message,href,entity_type,entity_id)
  values (new.user_id,v_type,v_title,v_message,'/account.html#account-orders','order',new.id);
  return new;
end; $$;
revoke all on function public.notify_order_customer() from public, anon, authenticated;
drop trigger if exists order_customer_notification on public.orders;
create trigger order_customer_notification after insert or update of order_status,confirmed_total,confirmed_tax,delivery_charge,payment_status
  on public.orders for each row execute function public.notify_order_customer();

create or replace function public.notify_repair_customer()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_type text; v_title text; v_message text;
begin
  if tg_op = 'INSERT' then
    v_type := 'repair_received'; v_title := 'Repair request received';
    v_message := 'Your repair request ' || new.ticket_number || ' is waiting for a technician at the selected base.';
  elsif new.status is distinct from old.status then
    v_type := 'repair_status'; v_title := 'Repair request updated';
    v_message := 'Repair ' || new.ticket_number || ' is now ' || replace(new.status, '_', ' ') || '.';
  elsif new.visit_at is distinct from old.visit_at and new.visit_at is not null then
    v_type := 'repair_visit'; v_title := 'Repair visit scheduled';
    v_message := 'A technician scheduled a visit for ' || new.ticket_number || '.';
  else return new;
  end if;
  insert into public.user_notifications(user_id,event_type,title,message,href,entity_type,entity_id)
  values (new.customer_id,v_type,v_title,v_message,'/repair.html#customer-repair-list','repair',new.id);
  return new;
end; $$;
revoke all on function public.notify_repair_customer() from public, anon, authenticated;
drop trigger if exists repair_customer_notification on public.repair_requests;
create trigger repair_customer_notification after insert or update of status,visit_at
  on public.repair_requests for each row execute function public.notify_repair_customer();

create table if not exists public.support_cases (
  id uuid primary key default gen_random_uuid(),
  case_number text not null unique default ('HT-SUP-' || to_char(now() at time zone 'Asia/Kolkata','YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,7))),
  customer_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  case_type text not null check (case_type in ('order','delivery','warranty','repair','other')),
  subject text not null check (length(trim(subject)) between 4 and 160),
  description text not null check (length(trim(description)) between 10 and 3000),
  order_id uuid references public.orders(id) on delete set null,
  repair_request_id uuid references public.repair_requests(id) on delete set null,
  status text not null default 'open' check (status in ('open','in_review','waiting_customer','resolved','closed')),
  priority text not null default 'normal' check (priority in ('normal','urgent')),
  assigned_admin_id uuid references auth.users(id) on delete set null,
  response_due_at timestamptz not null default (now() + interval '1 day'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (order_id is not null or repair_request_id is not null or case_type = 'other')
);
create index if not exists support_cases_customer_created_idx on public.support_cases(customer_id,created_at desc);
create index if not exists support_cases_inbox_idx on public.support_cases(status,response_due_at,created_at);
alter table public.support_cases enable row level security;
revoke all on public.support_cases from anon, authenticated;
grant select,insert on public.support_cases to authenticated;
grant update (status,priority,assigned_admin_id,response_due_at,updated_at) on public.support_cases to authenticated;
drop policy if exists "Customers and admins read support cases" on public.support_cases;
create policy "Customers and admins read support cases" on public.support_cases for select to authenticated
  using (customer_id=(select auth.uid()) or exists(select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin')));
drop policy if exists "Customers open their own support cases" on public.support_cases;
create policy "Customers open their own support cases" on public.support_cases for insert to authenticated
  with check (customer_id=(select auth.uid()) and status='open' and assigned_admin_id is null and priority='normal'
    and (order_id is null or exists(select 1 from public.orders o where o.id=order_id and o.user_id=(select auth.uid())))
    and (repair_request_id is null or exists(select 1 from public.repair_requests r where r.id=repair_request_id and r.customer_id=(select auth.uid()))));
drop policy if exists "Admins manage support cases" on public.support_cases;
create policy "Admins manage support cases" on public.support_cases for update to authenticated
  using (exists(select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin')))
  with check (exists(select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin')));

create table if not exists public.support_case_messages (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.support_cases(id) on delete cascade,
  author_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  author_role text not null check (author_role in ('customer','admin')),
  body text not null check (length(trim(body)) between 1 and 3000),
  created_at timestamptz not null default now()
);
create index if not exists support_case_messages_case_idx on public.support_case_messages(case_id,created_at);
alter table public.support_case_messages enable row level security;
revoke all on public.support_case_messages from anon, authenticated;
grant select,insert on public.support_case_messages to authenticated;
drop policy if exists "Case participants read messages" on public.support_case_messages;
create policy "Case participants read messages" on public.support_case_messages for select to authenticated
  using (exists(select 1 from public.support_cases c where c.id=case_id and (c.customer_id=(select auth.uid()) or exists(select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin')))));
drop policy if exists "Case participants add messages" on public.support_case_messages;
create policy "Case participants add messages" on public.support_case_messages for insert to authenticated
  with check (author_id=(select auth.uid()) and (
    (author_role='customer' and exists(select 1 from public.support_cases c where c.id=case_id and c.customer_id=(select auth.uid())))
    or (author_role='admin' and exists(select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin')))
  ));

create or replace function public.notify_support_case_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_title text; v_message text;
begin
  if tg_op='INSERT' then return new; end if;
  if new.status is distinct from old.status then
    v_title := 'Support case updated'; v_message := 'Your support case ' || new.case_number || ' is now ' || replace(new.status,'_',' ') || '.';
    insert into public.user_notifications(user_id,event_type,title,message,href,entity_type,entity_id)
    values(new.customer_id,'support_status',v_title,v_message,'/account.html#account-support','support',new.id);
  end if;
  return new;
end; $$;
revoke all on function public.notify_support_case_change() from public, anon, authenticated;
drop trigger if exists support_case_status_notification on public.support_cases;
create trigger support_case_status_notification after update of status on public.support_cases
  for each row execute function public.notify_support_case_change();

create or replace function public.notify_support_reply()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_case public.support_cases%rowtype;
begin
  select * into v_case from public.support_cases where id=new.case_id;
  if new.author_role='admin' then
    insert into public.user_notifications(user_id,event_type,title,message,href,entity_type,entity_id)
    values(v_case.customer_id,'support_reply','HASHTAG replied to your case',left(new.body,500),'/account.html#account-support','support',v_case.id);
  else
    update public.support_cases set status='in_review',updated_at=now() where id=v_case.id and status='waiting_customer';
  end if;
  return new;
end; $$;
revoke all on function public.notify_support_reply() from public, anon, authenticated;
drop trigger if exists support_reply_notification on public.support_case_messages;
create trigger support_reply_notification after insert on public.support_case_messages
  for each row execute function public.notify_support_reply();

create table if not exists public.support_case_attachments (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.support_cases(id) on delete cascade,
  uploaded_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  object_path text not null unique,
  caption text not null default '' check (length(caption)<=300),
  created_at timestamptz not null default now()
);
alter table public.support_case_attachments enable row level security;
revoke all on public.support_case_attachments from anon, authenticated;
grant select,insert on public.support_case_attachments to authenticated;
drop policy if exists "Support participants read case evidence" on public.support_case_attachments;
create policy "Support participants read case evidence" on public.support_case_attachments for select to authenticated
  using (exists(select 1 from public.support_cases c where c.id=case_id and (c.customer_id=(select auth.uid()) or exists(select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin')))));
drop policy if exists "Case owners and admins upload evidence" on public.support_case_attachments;
create policy "Case owners and admins upload evidence" on public.support_case_attachments for insert to authenticated
  with check (uploaded_by=(select auth.uid()) and exists(select 1 from public.support_cases c where c.id=case_id and (c.customer_id=(select auth.uid()) or exists(select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin')))));
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('support-evidence','support-evidence',false,20971520,array['image/jpeg','image/png','image/webp','video/mp4','video/webm'])
on conflict(id) do update set public=false,file_size_limit=20971520,allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists "Support participants upload case evidence" on storage.objects;
create policy "Support participants upload case evidence" on storage.objects for insert to authenticated
  with check(bucket_id='support-evidence' and exists(select 1 from public.support_cases c where c.id::text=(storage.foldername(name))[1] and (c.customer_id=(select auth.uid()) or exists(select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin')))));
drop policy if exists "Support participants read case evidence" on storage.objects;
create policy "Support participants read case evidence" on storage.objects for select to authenticated
  using(bucket_id='support-evidence' and exists(select 1 from public.support_cases c where c.id::text=(storage.foldername(name))[1] and (c.customer_id=(select auth.uid()) or exists(select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin')))));

alter table public.orders add column if not exists delivered_at timestamptz;
update public.orders o set delivered_at=coalesce((select max(e.created_at) from public.order_status_events e where e.order_id=o.id and e.to_status='delivered'),o.updated_at,now())
where o.order_status='delivered' and o.delivered_at is null;
create or replace function public.set_order_delivered_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.order_status='delivered' and old.order_status is distinct from new.order_status then new.delivered_at=now(); end if;
  return new;
end; $$;
drop trigger if exists order_delivered_timestamp on public.orders;
create trigger order_delivered_timestamp before update of order_status on public.orders for each row execute function public.set_order_delivered_at();

create table if not exists public.customer_devices (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references auth.users(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  item_index integer not null check(item_index>=0),
  model_name text not null,
  serial_number text not null check(length(trim(serial_number)) between 2 and 100),
  warranty_start_at timestamptz not null,
  warranty_months smallint not null default 12 check(warranty_months between 1 and 36),
  registered_at timestamptz not null default now(),
  unique(order_id,item_index)
);
create index if not exists customer_devices_owner_idx on public.customer_devices(customer_id,registered_at desc);
alter table public.customer_devices enable row level security;
revoke all on public.customer_devices from anon,authenticated;
grant select on public.customer_devices to authenticated;
grant insert(order_id,item_index,serial_number) on public.customer_devices to authenticated;
drop policy if exists "Customers read their registered devices" on public.customer_devices;
create policy "Customers read their registered devices" on public.customer_devices for select to authenticated using(customer_id=(select auth.uid()));
drop policy if exists "Customers register devices from delivered orders" on public.customer_devices;
create policy "Customers register devices from delivered orders" on public.customer_devices for insert to authenticated with check(
  customer_id=(select auth.uid()) and exists(select 1 from public.orders o where o.id=order_id and o.user_id=(select auth.uid()) and o.order_status='delivered' and o.delivered_at is not null and item_index<jsonb_array_length(o.items))
);
create or replace function public.validate_customer_device_registration()
returns trigger language plpgsql set search_path = '' as $$
declare v_order public.orders%rowtype; v_item jsonb;
begin
  select * into v_order from public.orders where id=new.order_id and user_id=auth.uid() and order_status='delivered' and delivered_at is not null;
  if not found or new.item_index<0 or new.item_index>=jsonb_array_length(v_order.items) then raise exception 'Register a laptop from your delivered HASHTAG order only' using errcode='22023'; end if;
  v_item:=v_order.items->new.item_index;
  new.customer_id:=auth.uid();
  new.model_name:=coalesce(v_item->>'name','HASHTAG laptop');
  new.warranty_start_at:=v_order.delivered_at;
  new.warranty_months:=12;
  return new;
end; $$;
drop trigger if exists validate_customer_device_registration on public.customer_devices;
create trigger validate_customer_device_registration before insert on public.customer_devices for each row execute function public.validate_customer_device_registration();

create table if not exists public.delivery_pin_coverage (
  postal_code text primary key check(postal_code ~ '^[0-9]{6}$'),
  city text not null check(city in ('Hyderabad','Visakhapatnam')),
  state text not null check((city='Hyderabad' and state='Telangana') or (city='Visakhapatnam' and state='Andhra Pradesh')),
  delivery_enabled boolean not null default true,
  estimated_days_min smallint check(estimated_days_min is null or estimated_days_min>=1),
  estimated_days_max smallint check(estimated_days_max is null or estimated_days_max>=estimated_days_min),
  internal_note text not null default '' check(length(internal_note)<=500),
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
alter table public.delivery_pin_coverage enable row level security;
revoke all on public.delivery_pin_coverage from anon,authenticated;
grant select on public.delivery_pin_coverage to anon,authenticated;
grant insert,update,delete on public.delivery_pin_coverage to authenticated;
drop policy if exists "Public can check active delivery PIN coverage" on public.delivery_pin_coverage;
create policy "Public can check active delivery PIN coverage" on public.delivery_pin_coverage for select to anon,authenticated using(delivery_enabled);
drop policy if exists "Admins manage delivery PIN coverage" on public.delivery_pin_coverage;
create policy "Admins manage delivery PIN coverage" on public.delivery_pin_coverage for all to authenticated
  using(exists(select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin')))
  with check(exists(select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin')));

create table if not exists public.operations_audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  target_type text not null,
  target_id text not null,
  details jsonb not null default '{}'::jsonb check(jsonb_typeof(details)='object'),
  created_at timestamptz not null default now()
);
create index if not exists operations_audit_created_idx on public.operations_audit_log(created_at desc);
alter table public.operations_audit_log enable row level security;
revoke all on public.operations_audit_log from anon,authenticated;
grant select on public.operations_audit_log to authenticated;
drop policy if exists "Admins review operational audit history" on public.operations_audit_log;
create policy "Admins review operational audit history" on public.operations_audit_log for select to authenticated
  using(exists(select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin')));
