-- Storage RLS policies cannot query repair_requests directly because customer
-- and technician roles intentionally have only column-level table privileges.
-- Keep the participant check behind a narrowly scoped SECURITY DEFINER helper.
create or replace function public.can_access_repair_evidence_object(p_object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.repair_requests r
    where r.id::text = (storage.foldername(p_object_name))[1]
      and (r.customer_id = (select auth.uid()) or r.assigned_technician_id = (select auth.uid()))
  );
$$;

revoke all on function public.can_access_repair_evidence_object(text) from public, anon;
grant execute on function public.can_access_repair_evidence_object(text) to authenticated;

drop policy if exists "Repair participants upload evidence" on storage.objects;
create policy "Repair participants upload evidence"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'repair-evidence'
    and public.can_access_repair_evidence_object(name)
  );

drop policy if exists "Repair participants read evidence" on storage.objects;
create policy "Repair participants read evidence"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'repair-evidence'
    and public.can_access_repair_evidence_object(name)
  );
