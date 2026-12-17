create table if not exists public.repair_messages (
  id uuid primary key default gen_random_uuid(),
  repair_request_id uuid not null references public.repair_requests(id) on delete cascade,
  author_id uuid not null references auth.users(id) default auth.uid(),
  author_role text not null check (author_role in ('customer','technician')),
  body text not null check (length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists repair_messages_request_idx on public.repair_messages (repair_request_id, created_at);
alter table public.repair_messages enable row level security;
revoke all on public.repair_messages from anon, authenticated;
grant select (id, repair_request_id, author_role, body, created_at) on public.repair_messages to authenticated;
create policy "Repair participants read chat messages" on public.repair_messages for select to authenticated
  using (exists (select 1 from public.repair_requests r where r.id = repair_request_id and (r.customer_id = (select auth.uid()) or r.assigned_technician_id = (select auth.uid()))));

create table if not exists public.repair_visit_preferences (
  repair_request_id uuid primary key references public.repair_requests(id) on delete cascade,
  customer_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  first_choice timestamptz not null,
  second_choice timestamptz,
  note text not null default '' check (length(note) <= 500),
  updated_at timestamptz not null default now()
);
alter table public.repair_visit_preferences enable row level security;
revoke all on public.repair_visit_preferences from anon, authenticated;
grant select (repair_request_id, first_choice, second_choice, note, updated_at) on public.repair_visit_preferences to authenticated;
create policy "Repair participants read visit preferences" on public.repair_visit_preferences for select to authenticated
  using (exists (select 1 from public.repair_requests r where r.id = repair_request_id and (r.customer_id = (select auth.uid()) or r.assigned_technician_id = (select auth.uid()))));

create table if not exists public.technician_availability (
  technician_id uuid not null default auth.uid() references public.technician_profiles(user_id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  starts_at time not null,
  ends_at time not null,
  is_available boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (technician_id, weekday),
  check (ends_at > starts_at)
);
alter table public.technician_availability enable row level security;
revoke all on public.technician_availability from anon, authenticated;
grant select, insert, update, delete on public.technician_availability to authenticated;
create policy "Technicians manage only their own availability" on public.technician_availability for all to authenticated
  using (technician_id = (select auth.uid()) and exists (select 1 from public.technician_profiles tp where tp.user_id = (select auth.uid()) and tp.is_active))
  with check (technician_id = (select auth.uid()) and exists (select 1 from public.technician_profiles tp where tp.user_id = (select auth.uid()) and tp.is_active));

create table if not exists public.repair_parts_inventory (
  id uuid primary key default gen_random_uuid(),
  service_base text not null check (service_base in ('Hyderabad','Visakhapatnam')),
  sku text not null check (length(trim(sku)) between 1 and 80),
  part_name text not null check (length(trim(part_name)) between 2 and 160),
  quantity integer not null default 0 check (quantity >= 0),
  low_stock_threshold integer not null default 1 check (low_stock_threshold >= 0),
  updated_by uuid not null default auth.uid() references public.technician_profiles(user_id),
  updated_at timestamptz not null default now(),
  unique (service_base, sku)
);
create index if not exists repair_parts_base_idx on public.repair_parts_inventory (service_base, quantity);
alter table public.repair_parts_inventory enable row level security;
revoke all on public.repair_parts_inventory from anon, authenticated;
grant select (id, service_base, sku, part_name, quantity, low_stock_threshold, updated_at) on public.repair_parts_inventory to authenticated;
grant insert (service_base, sku, part_name, quantity, low_stock_threshold, updated_by) on public.repair_parts_inventory to authenticated;
grant update (sku, part_name, quantity, low_stock_threshold, updated_by, updated_at) on public.repair_parts_inventory to authenticated;
grant delete on public.repair_parts_inventory to authenticated;
create policy "Technicians can read inventory at their base" on public.repair_parts_inventory for select to authenticated
  using (exists (select 1 from public.technician_profiles tp where tp.user_id = (select auth.uid()) and tp.is_active and tp.service_base = repair_parts_inventory.service_base));
create policy "Technicians can add inventory at their base" on public.repair_parts_inventory for insert to authenticated
  with check (updated_by = (select auth.uid()) and exists (select 1 from public.technician_profiles tp where tp.user_id = (select auth.uid()) and tp.is_active and tp.service_base = repair_parts_inventory.service_base));
create policy "Technicians can update inventory at their base" on public.repair_parts_inventory for update to authenticated
  using (exists (select 1 from public.technician_profiles tp where tp.user_id = (select auth.uid()) and tp.is_active and tp.service_base = repair_parts_inventory.service_base))
  with check (updated_by = (select auth.uid()) and exists (select 1 from public.technician_profiles tp where tp.user_id = (select auth.uid()) and tp.is_active and tp.service_base = repair_parts_inventory.service_base));
create policy "Technicians can delete inventory at their base" on public.repair_parts_inventory for delete to authenticated
  using (exists (select 1 from public.technician_profiles tp where tp.user_id = (select auth.uid()) and tp.is_active and tp.service_base = repair_parts_inventory.service_base));

create table if not exists public.repair_ratings (
  id uuid primary key default gen_random_uuid(),
  repair_request_id uuid not null unique references public.repair_requests(id) on delete cascade,
  customer_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  technician_id uuid not null references public.technician_profiles(user_id),
  stars smallint not null check (stars between 1 and 5),
  feedback text not null default '' check (length(feedback) <= 1000),
  created_at timestamptz not null default now()
);
alter table public.repair_ratings enable row level security;
revoke all on public.repair_ratings from anon, authenticated;
grant select (id, repair_request_id, stars, feedback, created_at) on public.repair_ratings to authenticated;
create policy "Customers and assigned technicians can read ratings" on public.repair_ratings for select to authenticated
  using (customer_id = (select auth.uid()) or technician_id = (select auth.uid()));

create or replace function public.redact_repair_contact_details()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.description := regexp_replace(new.description, '[[:alnum:]._%+-]+@[[:alnum:].-]+[.][A-Za-z]{2,}', '[email hidden]', 'gi');
  new.description := regexp_replace(new.description, '[+]?[0-9][0-9[:space:]().-]{8,}[0-9]', '[number hidden]', 'g');
  return new;
end $$;
drop trigger if exists redact_repair_contact_details_trigger on public.repair_requests;
create trigger redact_repair_contact_details_trigger before insert or update of description on public.repair_requests
  for each row execute function public.redact_repair_contact_details();

create or replace function public.send_repair_message(p_request_id uuid, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_role text; v_id uuid;
  v_body text;
begin
  if v_uid is null or length(trim(p_body)) not between 1 and 2000 then raise exception 'Sign in and enter a message'; end if;
  v_body := regexp_replace(p_body, '[[:alnum:]._%+-]+@[[:alnum:].-]+[.][A-Za-z]{2,}', '[email hidden]', 'gi');
  v_body := regexp_replace(v_body, '[+]?[0-9][0-9[:space:]().-]{8,}[0-9]', '[number hidden]', 'g');
  if exists (select 1 from public.repair_requests r where r.id=p_request_id and r.customer_id=v_uid) then v_role := 'customer';
  elsif exists (select 1 from public.repair_requests r join public.technician_profiles tp on tp.user_id=v_uid and tp.is_active where r.id=p_request_id and r.assigned_technician_id=v_uid) then v_role := 'technician';
  else raise exception 'You are not a participant in this repair'; end if;
  insert into public.repair_messages (repair_request_id,author_id,author_role,body) values (p_request_id,v_uid,v_role,trim(v_body)) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.send_repair_message(uuid,text) from public, anon;
grant execute on function public.send_repair_message(uuid,text) to authenticated;

create or replace function public.set_repair_visit_preferences(p_request_id uuid,p_first_choice timestamptz,p_second_choice timestamptz,p_note text default '')
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_customer uuid := auth.uid(); v_count integer;
begin
  if p_first_choice is null or p_first_choice <= now() or (p_second_choice is not null and p_second_choice <= now()) then raise exception 'Choose future visit times'; end if;
  insert into public.repair_visit_preferences (repair_request_id,customer_id,first_choice,second_choice,note)
  select r.id,v_customer,p_first_choice,p_second_choice,coalesce(p_note,'') from public.repair_requests r
  where r.id=p_request_id and r.customer_id=v_customer and r.status in ('new','accepted','contacted','visit_scheduled')
  on conflict (repair_request_id) do update set first_choice=excluded.first_choice,second_choice=excluded.second_choice,note=excluded.note,updated_at=now()
  where public.repair_visit_preferences.customer_id=v_customer;
  get diagnostics v_count = row_count;
  if v_count=0 then raise exception 'Visit preferences cannot be changed for this request'; end if;
  return true;
end $$;
revoke all on function public.set_repair_visit_preferences(uuid,timestamptz,timestamptz,text) from public, anon;
grant execute on function public.set_repair_visit_preferences(uuid,timestamptz,timestamptz,text) to authenticated;

create or replace function public.submit_repair_rating(p_request_id uuid,p_stars smallint,p_feedback text default '')
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if p_stars not between 1 and 5 then raise exception 'Rating must be between 1 and 5 stars'; end if;
  insert into public.repair_ratings (repair_request_id,customer_id,technician_id,stars,feedback)
  select r.id,auth.uid(),r.assigned_technician_id,p_stars,coalesce(p_feedback,'') from public.repair_requests r
  where r.id=p_request_id and r.customer_id=auth.uid() and r.status='completed'
  returning id into v_id;
  if v_id is null then raise exception 'Only completed repairs can be rated; one rating is allowed per repair'; end if;
  return v_id;
end $$;
revoke all on function public.submit_repair_rating(uuid,smallint,text) from public, anon;
grant execute on function public.submit_repair_rating(uuid,smallint,text) to authenticated;
