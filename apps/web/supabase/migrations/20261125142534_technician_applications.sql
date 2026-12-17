create table if not exists public.technician_applications (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (length(trim(display_name)) between 2 and 100),
  contact_phone text not null check (
    contact_phone ~ '^[+0-9 ()-]{8,20}$'
    and length(regexp_replace(contact_phone, '[^0-9]', '', 'g')) between 8 and 15
  ),
  service_base text not null check (service_base in ('Hyderabad','Visakhapatnam')),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

alter table public.technician_applications enable row level security;
revoke all on public.technician_applications from anon, authenticated;
grant select (user_id,display_name,contact_phone,service_base,status,created_at,reviewed_at)
  on public.technician_applications to authenticated;
grant insert (user_id,display_name,contact_phone,service_base)
  on public.technician_applications to authenticated;

create policy "Applicants read only their own application"
  on public.technician_applications for select to authenticated
  using (user_id=(select auth.uid()));
create policy "Applicants submit one application for themselves"
  on public.technician_applications for insert to authenticated
  with check (user_id=(select auth.uid()));
