-- Keep the Storage authorization helper outside PostgREST's exposed schemas.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create or replace function private.can_access_repair_evidence_object(p_object_name text)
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

revoke all on function private.can_access_repair_evidence_object(text) from public, anon;
grant execute on function private.can_access_repair_evidence_object(text) to authenticated;

drop policy if exists "Repair participants upload evidence" on storage.objects;
drop policy if exists "Repair participants read evidence" on storage.objects;
drop function if exists public.can_access_repair_evidence_object(text);

create policy "Repair participants upload evidence"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'repair-evidence'
    and private.can_access_repair_evidence_object(name)
  );

drop policy if exists "Repair participants read evidence" on storage.objects;
create policy "Repair participants read evidence"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'repair-evidence'
    and private.can_access_repair_evidence_object(name)
  );
