-- Keep approval mutations inside the audited, authorization-checking RPC.
revoke update on public.technician_applications from authenticated;
revoke update (status,reviewed_at,reviewed_by) on public.technician_applications from authenticated;
drop policy if exists "Admins review technician applications" on public.technician_applications;
