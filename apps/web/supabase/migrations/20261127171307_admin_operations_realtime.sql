do $$
declare
  t text;
begin
  foreach t in array array['orders','repair_requests','repair_estimates','repair_payments','support_cases','technician_applications'] loop
    if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;
