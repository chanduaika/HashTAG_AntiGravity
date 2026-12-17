-- Applicants may create and read only their own technician application.
-- The RLS policies from technician_applications remain the row-level guard.
grant select (user_id, display_name, contact_phone, service_base, status,
  created_at, reviewed_at) on public.technician_applications to authenticated;
grant insert (user_id, display_name, contact_phone, service_base)
  on public.technician_applications to authenticated;
