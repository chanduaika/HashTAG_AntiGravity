create table if not exists public.technician_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (length(trim(display_name)) between 2 and 100),
  service_base text not null check (service_base in ('Hyderabad', 'Visakhapatnam')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.technician_profiles enable row level security;
revoke all on public.technician_profiles from anon, authenticated;
grant select on public.technician_profiles to authenticated;
create policy "Technicians can read their own active profile"
  on public.technician_profiles for select to authenticated
  using ((select auth.uid()) = user_id and is_active);

create table if not exists public.repair_requests (
  id uuid primary key default gen_random_uuid(),
  ticket_number text not null unique default ('HT-SVC-' || to_char(now() at time zone 'Asia/Kolkata', 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 7))),
  customer_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  laptop_model text not null check (length(trim(laptop_model)) between 2 and 120),
  serial_number text not null default '' check (length(serial_number) <= 100),
  issue_type text not null check (issue_type in ('Battery fault', 'Screen fault', 'Motherboard fault', 'Other issue')),
  description text not null check (length(trim(description)) between 10 and 1600),
  service_base text not null check (service_base in ('Hyderabad', 'Visakhapatnam')),
  address_line1 text not null check (length(trim(address_line1)) between 5 and 240),
  address_line2 text not null default '',
  landmark text not null default '',
  city text not null check (length(trim(city)) between 2 and 100),
  state text not null check (state in ('Telangana', 'Andhra Pradesh')),
  postal_code text not null check (postal_code ~ '^[0-9]{6}$'),
  status text not null default 'new' check (status in ('new', 'accepted', 'contacted', 'visit_scheduled', 'inspected', 'awaiting_customer_approval', 'repair_in_progress', 'estimate_declined', 'cancellation_requested', 'cancelled', 'completed', 'needs_coordinator')),
  assigned_technician_id uuid references public.technician_profiles(user_id) on delete set null,
  accepted_at timestamptz,
  editable_until timestamptz not null default (now() + interval '1 hour'),
  visit_at timestamptz,
  technician_notes text not null default '',
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((city <> 'Hyderabad' or state = 'Telangana') and (city <> 'Visakhapatnam' or state = 'Andhra Pradesh')),
  check ((status = 'new' and assigned_technician_id is null and accepted_at is null) or (status <> 'new' and status <> 'cancelled' and assigned_technician_id is not null) or status = 'cancelled')
);
create index if not exists repair_requests_base_queue_idx on public.repair_requests (service_base, status, created_at);
create index if not exists repair_requests_assigned_idx on public.repair_requests (assigned_technician_id, status, created_at desc);
create index if not exists repair_requests_customer_idx on public.repair_requests (customer_id, created_at desc);
alter table public.repair_requests enable row level security;
revoke all on public.repair_requests from anon, authenticated;
grant select (id, ticket_number, laptop_model, serial_number, issue_type, description, service_base, address_line1, address_line2, landmark, city, state, postal_code, status, assigned_technician_id, accepted_at, editable_until, visit_at, created_at, updated_at, completed_at) on public.repair_requests to authenticated;
grant insert (laptop_model, serial_number, issue_type, description, service_base, address_line1, address_line2, landmark, city, state, postal_code) on public.repair_requests to authenticated;
create policy "Customers can read their repair requests and technicians their base queue"
  on public.repair_requests for select to authenticated
  using (
    customer_id = (select auth.uid())
    or exists (select 1 from public.technician_profiles tp where tp.user_id = (select auth.uid()) and tp.is_active and tp.service_base = repair_requests.service_base)
  );
create policy "Customers can submit their own repair requests"
  on public.repair_requests for insert to authenticated
  with check (customer_id = (select auth.uid()) and status = 'new' and assigned_technician_id is null and accepted_at is null);

create table if not exists public.repair_updates (
  id uuid primary key default gen_random_uuid(),
  repair_request_id uuid not null references public.repair_requests(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null,
  message text not null,
  created_at timestamptz not null default now()
);
create index if not exists repair_updates_owner_idx on public.repair_updates (owner_id, created_at desc);
alter table public.repair_updates enable row level security;
revoke all on public.repair_updates from anon, authenticated;
grant select (id, repair_request_id, event_type, message, created_at) on public.repair_updates to authenticated;
create policy "Customers read their own repair updates"
  on public.repair_updates for select to authenticated
  using (owner_id = (select auth.uid()));

create or replace function public.add_repair_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_message text;
  v_event text;
begin
  if tg_op = 'INSERT' then
    v_event := 'request_received';
    v_message := 'Your repair request was received. A technician from the selected base can review it.';
  elsif new.status is distinct from old.status then
    v_event := 'status_' || new.status;
    v_message := case new.status
      when 'accepted' then 'A technician accepted your repair request.'
      when 'contacted' then 'A technician sent you an update about your request.'
      when 'visit_scheduled' then 'A service visit has been scheduled.'
      when 'inspected' then 'Your laptop inspection is complete. An estimate will follow.'
      when 'awaiting_customer_approval' then 'Your repair estimate is ready for review.'
      when 'repair_in_progress' then 'Your estimate was approved and repair work has started.'
      when 'estimate_declined' then 'The estimate was declined. Contact HASHTAG support if you want to discuss next steps.'
      when 'cancellation_requested' then 'Your cancellation request was sent to the service team.'
      when 'cancelled' then 'Your repair request was cancelled.'
      when 'completed' then 'Your repair job was marked complete.'
      when 'needs_coordinator' then 'Your request needs follow-up from the HASHTAG service team.'
      else 'Your repair request has a new update.'
    end;
  elsif new.visit_at is distinct from old.visit_at and new.visit_at is not null then
    v_event := 'visit_time_changed';
    v_message := 'Your service visit time was updated.';
  else
    return new;
  end if;
  insert into public.repair_updates (repair_request_id, owner_id, event_type, message)
  values (new.id, new.customer_id, v_event, v_message);
  return new;
end;
$$;
drop trigger if exists repair_request_updates_trigger on public.repair_requests;
create trigger repair_request_updates_trigger
  after insert or update of status, visit_at on public.repair_requests
  for each row execute function public.add_repair_update();

create table if not exists public.repair_price_catalog (
  id uuid primary key default gen_random_uuid(),
  service_base text not null check (service_base in ('Hyderabad', 'Visakhapatnam')),
  issue_type text not null check (issue_type in ('Battery fault', 'Screen fault', 'Motherboard fault', 'Other issue')),
  label text not null check (length(trim(label)) between 2 and 120),
  fixed_amount numeric(10,2) not null check (fixed_amount > 0),
  active boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.repair_price_catalog enable row level security;
revoke all on public.repair_price_catalog from anon, authenticated;
grant select on public.repair_price_catalog to authenticated;
create policy "Technicians can read active prices for their base"
  on public.repair_price_catalog for select to authenticated
  using (active and exists (select 1 from public.technician_profiles tp where tp.user_id = (select auth.uid()) and tp.is_active and tp.service_base = repair_price_catalog.service_base));

create table if not exists public.repair_estimates (
  id uuid primary key default gen_random_uuid(),
  repair_request_id uuid not null references public.repair_requests(id) on delete cascade,
  price_catalog_id uuid references public.repair_price_catalog(id),
  technician_id uuid not null references public.technician_profiles(user_id),
  pricing_mode text not null check (pricing_mode in ('fixed', 'custom')),
  labor_amount numeric(10,2) not null default 0 check (labor_amount >= 0),
  parts_amount numeric(10,2) not null default 0 check (parts_amount >= 0),
  total_amount numeric(10,2) not null check (total_amount > 0),
  note text not null default '' check (length(note) <= 1200),
  status text not null default 'awaiting_customer' check (status in ('awaiting_customer', 'approved', 'declined', 'superseded')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index if not exists repair_estimates_request_idx on public.repair_estimates (repair_request_id, created_at desc);
alter table public.repair_estimates enable row level security;
revoke all on public.repair_estimates from anon, authenticated;
grant select (id, repair_request_id, pricing_mode, labor_amount, parts_amount, total_amount, note, status, created_at, decided_at) on public.repair_estimates to authenticated;
create policy "Customers and assigned technicians can read repair estimates"
  on public.repair_estimates for select to authenticated
  using (
    exists (select 1 from public.repair_requests r where r.id = repair_request_id and r.customer_id = (select auth.uid()))
    or exists (select 1 from public.repair_requests r where r.id = repair_request_id and r.assigned_technician_id = (select auth.uid()))
  );

create table if not exists public.repair_internal_notes (
  id uuid primary key default gen_random_uuid(),
  repair_request_id uuid not null references public.repair_requests(id) on delete cascade,
  technician_id uuid not null references public.technician_profiles(user_id),
  note text not null check (length(trim(note)) between 2 and 1600),
  created_at timestamptz not null default now()
);
alter table public.repair_internal_notes enable row level security;
revoke all on public.repair_internal_notes from anon, authenticated;
grant select on public.repair_internal_notes to authenticated;
create policy "Only the assigned technician reads internal notes"
  on public.repair_internal_notes for select to authenticated
  using (technician_id = (select auth.uid()));

create table if not exists public.repair_evidence (
  id uuid primary key default gen_random_uuid(),
  repair_request_id uuid not null references public.repair_requests(id) on delete cascade,
  uploaded_by uuid not null references auth.users(id),
  object_path text not null unique,
  caption text not null default '' check (length(caption) <= 300),
  created_at timestamptz not null default now()
);
alter table public.repair_evidence enable row level security;
revoke all on public.repair_evidence from anon, authenticated;
grant select (id, repair_request_id, object_path, caption, created_at) on public.repair_evidence to authenticated;
create policy "Customers and assigned technicians read repair evidence"
  on public.repair_evidence for select to authenticated
  using (
    exists (select 1 from public.repair_requests r where r.id = repair_request_id and r.customer_id = (select auth.uid()))
    or exists (select 1 from public.repair_requests r where r.id = repair_request_id and r.assigned_technician_id = (select auth.uid()))
  );

create table if not exists public.repair_payments (
  id uuid primary key default gen_random_uuid(),
  repair_request_id uuid not null unique references public.repair_requests(id) on delete cascade,
  customer_id uuid not null references auth.users(id),
  technician_id uuid not null references public.technician_profiles(user_id),
  receipt_code text not null unique default ('HT-RCP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))),
  amount numeric(10,2) not null check (amount > 0),
  method text not null check (method in ('upi', 'cash')),
  commission_rate numeric(5,4) not null default 0.01 check (commission_rate = 0.01),
  commission_amount numeric(10,2) not null check (commission_amount >= 0),
  recorded_at timestamptz not null default now()
);
alter table public.repair_payments enable row level security;
revoke all on public.repair_payments from anon, authenticated;
grant select (repair_request_id, receipt_code, amount, method, commission_amount, recorded_at) on public.repair_payments to authenticated;
create policy "Customers and assigned technicians read repair receipts"
  on public.repair_payments for select to authenticated
  using (customer_id = (select auth.uid()) or technician_id = (select auth.uid()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('repair-evidence', 'repair-evidence', false, 20971520, array['image/jpeg','image/png','image/webp','video/mp4','video/webm'])
on conflict (id) do update set public = false, file_size_limit = 20971520, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "Repair participants upload evidence" on storage.objects;
create policy "Repair participants upload evidence"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'repair-evidence'
    and exists (select 1 from public.repair_requests r where r.id::text = (storage.foldername(name))[1] and (r.customer_id = (select auth.uid()) or r.assigned_technician_id = (select auth.uid())))
  );
drop policy if exists "Repair participants read evidence" on storage.objects;
create policy "Repair participants read evidence"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'repair-evidence'
    and exists (select 1 from public.repair_requests r where r.id::text = (storage.foldername(name))[1] and (r.customer_id = (select auth.uid()) or r.assigned_technician_id = (select auth.uid())))
  );

create or replace function public.claim_repair_request(p_request_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_base text;
  v_count integer;
begin
  if v_uid is null then raise exception 'Sign in required'; end if;
  select tp.service_base into v_base from public.technician_profiles tp where tp.user_id = v_uid and tp.is_active;
  if v_base is null then raise exception 'Active technician account required'; end if;
  update public.repair_requests r
  set assigned_technician_id = v_uid, status = 'accepted', accepted_at = now(), updated_at = now()
  where r.id = p_request_id and r.service_base = v_base and r.status = 'new' and r.assigned_technician_id is null;
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;
revoke all on function public.claim_repair_request(uuid) from public, anon;
grant execute on function public.claim_repair_request(uuid) to authenticated;

create or replace function public.update_repair_request(
  p_request_id uuid, p_laptop_model text, p_serial_number text, p_issue_type text, p_description text,
  p_service_base text, p_address_line1 text, p_address_line2 text, p_landmark text, p_city text, p_state text, p_postal_code text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare v_count integer;
begin
  update public.repair_requests r set
    laptop_model = p_laptop_model, serial_number = coalesce(p_serial_number, ''), issue_type = p_issue_type,
    description = p_description, service_base = p_service_base, address_line1 = p_address_line1,
    address_line2 = coalesce(p_address_line2, ''), landmark = coalesce(p_landmark, ''), city = p_city,
    state = p_state, postal_code = p_postal_code, updated_at = now()
  where r.id = p_request_id and r.customer_id = auth.uid() and r.status = 'new' and r.editable_until > now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;
revoke all on function public.update_repair_request(uuid,text,text,text,text,text,text,text,text,text,text,text) from public, anon;
grant execute on function public.update_repair_request(uuid,text,text,text,text,text,text,text,text,text,text,text) to authenticated;

create or replace function public.cancel_repair_request(p_request_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare v_count integer;
begin
  update public.repair_requests r set status = case when r.status = 'new' then 'cancelled' else 'cancellation_requested' end, updated_at = now()
  where r.id = p_request_id and r.customer_id = auth.uid() and r.status not in ('completed','cancelled','cancellation_requested');
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;
revoke all on function public.cancel_repair_request(uuid) from public, anon;
grant execute on function public.cancel_repair_request(uuid) to authenticated;

create or replace function public.update_repair_job(p_request_id uuid, p_status text, p_visit_at timestamptz default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare v_current text; v_uid uuid := auth.uid(); v_count integer;
begin
  select r.status into v_current from public.repair_requests r where r.id = p_request_id and r.assigned_technician_id = v_uid for update;
  if not found then raise exception 'Request is not assigned to your technician account'; end if;
  if p_status not in ('contacted','visit_scheduled','inspected','completed','needs_coordinator','cancelled') then raise exception 'Unsupported status'; end if;
  if p_status = 'visit_scheduled' and (p_visit_at is null or p_visit_at < now()) then raise exception 'Choose a future visit time'; end if;
  if not (
    (v_current = 'accepted' and p_status in ('contacted','visit_scheduled','needs_coordinator','cancelled')) or
    (v_current = 'contacted' and p_status in ('visit_scheduled','inspected','needs_coordinator','cancelled')) or
    (v_current = 'visit_scheduled' and p_status in ('contacted','inspected','needs_coordinator','cancelled')) or
    (v_current = 'inspected' and p_status in ('needs_coordinator','cancelled')) or
    (v_current = 'awaiting_customer_approval' and p_status = 'needs_coordinator') or
    (v_current = 'repair_in_progress' and p_status in ('completed','needs_coordinator')) or
    (v_current = 'cancellation_requested' and p_status in ('cancelled','needs_coordinator'))
  ) then raise exception 'That status change is not allowed'; end if;
  update public.repair_requests r set status = p_status, visit_at = case when p_status = 'visit_scheduled' then p_visit_at else r.visit_at end,
    completed_at = case when p_status = 'completed' then now() else r.completed_at end, updated_at = now()
  where r.id = p_request_id and r.assigned_technician_id = v_uid;
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;
revoke all on function public.update_repair_job(uuid,text,timestamptz) from public, anon;
grant execute on function public.update_repair_job(uuid,text,timestamptz) to authenticated;

create or replace function public.submit_repair_estimate(p_request_id uuid, p_fixed_price_id uuid, p_labor_amount numeric, p_parts_amount numeric, p_note text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_uid uuid := auth.uid(); v_req public.repair_requests%rowtype; v_price public.repair_price_catalog%rowtype; v_labor numeric; v_parts numeric; v_total numeric; v_mode text; v_id uuid;
begin
  select * into v_req from public.repair_requests r where r.id = p_request_id and r.assigned_technician_id = v_uid for update;
  if not found or v_req.status <> 'inspected' then raise exception 'The assigned technician must inspect the laptop before quoting'; end if;
  if p_fixed_price_id is not null then
    select * into v_price from public.repair_price_catalog c where c.id = p_fixed_price_id and c.active and c.service_base = v_req.service_base and c.issue_type = v_req.issue_type;
    if not found then raise exception 'That fixed price is unavailable for this request'; end if;
    v_labor := v_price.fixed_amount; v_parts := 0; v_total := v_price.fixed_amount; v_mode := 'fixed';
  else
    v_labor := coalesce(p_labor_amount,0); v_parts := coalesce(p_parts_amount,0); v_total := v_labor + v_parts; v_mode := 'custom';
    if v_labor < 0 or v_parts < 0 or v_total <= 0 then raise exception 'Enter a valid positive estimate'; end if;
  end if;
  update public.repair_estimates e set status = 'superseded' where e.repair_request_id = p_request_id and e.status = 'awaiting_customer';
  insert into public.repair_estimates (repair_request_id,price_catalog_id,technician_id,pricing_mode,labor_amount,parts_amount,total_amount,note)
  values (p_request_id,p_fixed_price_id,v_uid,v_mode,v_labor,v_parts,v_total,coalesce(p_note,'')) returning id into v_id;
  update public.repair_requests r set status = 'awaiting_customer_approval', updated_at = now() where r.id = p_request_id;
  return v_id;
end;
$$;
revoke all on function public.submit_repair_estimate(uuid,uuid,numeric,numeric,text) from public, anon;
grant execute on function public.submit_repair_estimate(uuid,uuid,numeric,numeric,text) to authenticated;

create or replace function public.respond_repair_estimate(p_estimate_id uuid, p_approved boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare v_req uuid; v_count integer;
begin
  select e.repair_request_id into v_req from public.repair_estimates e join public.repair_requests r on r.id = e.repair_request_id
  where e.id = p_estimate_id and r.customer_id = auth.uid() and e.status = 'awaiting_customer' for update of e, r;
  if not found then return false; end if;
  update public.repair_estimates set status = case when p_approved then 'approved' else 'declined' end, decided_at = now() where id = p_estimate_id;
  update public.repair_requests set status = case when p_approved then 'repair_in_progress' else 'estimate_declined' end, updated_at = now() where id = v_req;
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;
revoke all on function public.respond_repair_estimate(uuid,boolean) from public, anon;
grant execute on function public.respond_repair_estimate(uuid,boolean) to authenticated;

create or replace function public.add_repair_internal_note(p_request_id uuid, p_note text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_id uuid;
begin
  insert into public.repair_internal_notes (repair_request_id, technician_id, note)
  select r.id, auth.uid(), p_note from public.repair_requests r join public.technician_profiles tp on tp.user_id = auth.uid() and tp.is_active
  where r.id = p_request_id and r.assigned_technician_id = auth.uid() returning id into v_id;
  if v_id is null then raise exception 'Only the assigned active technician may add internal notes'; end if;
  return v_id;
end;
$$;
revoke all on function public.add_repair_internal_note(uuid,text) from public, anon;
grant execute on function public.add_repair_internal_note(uuid,text) to authenticated;

create or replace function public.add_repair_evidence(p_request_id uuid, p_object_path text, p_caption text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_id uuid;
begin
  if split_part(p_object_path,'/',1) <> p_request_id::text then raise exception 'Evidence path must start with the repair request ID'; end if;
  insert into public.repair_evidence (repair_request_id, uploaded_by, object_path, caption)
  select r.id, auth.uid(), p_object_path, coalesce(p_caption,'') from public.repair_requests r
  where r.id = p_request_id and (r.customer_id = auth.uid() or r.assigned_technician_id = auth.uid()) returning id into v_id;
  if v_id is null then raise exception 'You cannot attach evidence to this request'; end if;
  return v_id;
end;
$$;
revoke all on function public.add_repair_evidence(uuid,text,text) from public, anon;
grant execute on function public.add_repair_evidence(uuid,text,text) to authenticated;

create or replace function public.record_repair_payment(p_request_id uuid, p_amount numeric, p_method text)
returns table (receipt_code text, commission_amount numeric)
language plpgsql
security definer
set search_path = ''
as $$
declare v_req public.repair_requests%rowtype; v_receipt text; v_commission numeric;
begin
  select * into v_req from public.repair_requests r where r.id = p_request_id and r.assigned_technician_id = auth.uid() for update;
  if not found or v_req.status <> 'completed' then raise exception 'Only the assigned technician can record payment for a completed job'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter a positive collected amount'; end if;
  if p_method not in ('upi','cash') then raise exception 'Choose UPI or cash'; end if;
  v_commission := round(p_amount * 0.01,2);
  insert into public.repair_payments (repair_request_id,customer_id,technician_id,amount,method,commission_rate,commission_amount)
  values (p_request_id,v_req.customer_id,auth.uid(),p_amount,p_method,0.01,v_commission) returning public.repair_payments.receipt_code into v_receipt;
  insert into public.repair_updates (repair_request_id,owner_id,event_type,message)
  values (p_request_id,v_req.customer_id,'payment_recorded','The technician recorded a service payment. Your receipt is available in your account.');
  return query select v_receipt,v_commission;
end;
$$;
revoke all on function public.record_repair_payment(uuid,numeric,text) from public, anon;
grant execute on function public.record_repair_payment(uuid,numeric,text) to authenticated;

create or replace function public.cancel_repair_request_by_technician(p_request_id uuid)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select public.update_repair_job(p_request_id, 'needs_coordinator', null)
$$;
revoke all on function public.cancel_repair_request_by_technician(uuid) from public, anon;
grant execute on function public.cancel_repair_request_by_technician(uuid) to authenticated;

