-- Force technicians through the structured completion workflow; the legacy RPC may not bypass it.
create or replace function public.update_repair_job(p_request_id uuid,p_status text,p_visit_at timestamptz default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_current text; v_uid uuid:=auth.uid(); v_count integer;
begin
  select r.status into v_current from public.repair_requests r where r.id=p_request_id and r.assigned_technician_id=v_uid for update;
  if not found then raise exception 'Request is not assigned to your technician account'; end if;
  if p_status not in ('contacted','visit_scheduled','inspected','needs_coordinator','cancelled') then raise exception 'Unsupported status. Use the completion checklist to finish an approved repair.'; end if;
  if p_status='visit_scheduled' and (p_visit_at is null or p_visit_at<now()) then raise exception 'Choose a future visit time'; end if;
  if not (
    (v_current='accepted' and p_status in ('contacted','visit_scheduled','needs_coordinator','cancelled')) or
    (v_current='contacted' and p_status in ('visit_scheduled','inspected','needs_coordinator','cancelled')) or
    (v_current='visit_scheduled' and p_status in ('contacted','inspected','needs_coordinator','cancelled')) or
    (v_current='inspected' and p_status in ('needs_coordinator','cancelled')) or
    (v_current='awaiting_customer_approval' and p_status='needs_coordinator') or
    (v_current='repair_in_progress' and p_status='needs_coordinator') or
    (v_current='cancellation_requested' and p_status in ('cancelled','needs_coordinator'))
  ) then raise exception 'That status change is not allowed'; end if;
  update public.repair_requests r set status=p_status,visit_at=case when p_status='visit_scheduled' then p_visit_at else r.visit_at end,updated_at=now()
  where r.id=p_request_id and r.assigned_technician_id=v_uid;
  get diagnostics v_count=row_count; return v_count=1;
end; $$;
revoke all on function public.update_repair_job(uuid,text,timestamptz) from public,anon;
grant execute on function public.update_repair_job(uuid,text,timestamptz) to authenticated;
