alter table public.repair_requests add column if not exists completion_receipt_code text unique;

create or replace function public.complete_repair_job(p_request_id uuid,p_checklist jsonb,p_completion_note text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_req public.repair_requests%rowtype; v_count integer; v_receipt text;
begin
  select * into v_req from public.repair_requests where id=p_request_id and assigned_technician_id=auth.uid() for update;
  if not found or v_req.status<>'repair_in_progress' then raise exception 'Only the assigned technician can complete an approved repair'; end if;
  if jsonb_typeof(p_checklist)<>'object' or not coalesce((p_checklist->>'inspection_recorded')::boolean,false)
    or not coalesce((p_checklist->>'customer_approval_confirmed')::boolean,false)
    or not coalesce((p_checklist->>'parts_recorded')::boolean,false)
    or not coalesce((p_checklist->>'functional_test_passed')::boolean,false)
    or not coalesce((p_checklist->>'completion_explained')::boolean,false) then raise exception 'Complete every required job checklist item first'; end if;
  if length(trim(coalesce(p_completion_note,'')))<10 then raise exception 'Add a short completion summary for the customer'; end if;
  if not exists(select 1 from public.repair_evidence e where e.repair_request_id=p_request_id and e.uploaded_by=auth.uid()) then raise exception 'Upload at least one repair completion photo or video before completing this job'; end if;
  if not exists(select 1 from public.repair_estimates e where e.repair_request_id=p_request_id and e.status='approved') then raise exception 'Customer approval is required before completing paid work'; end if;
  v_receipt:='HT-RCP-'||to_char(now() at time zone 'Asia/Kolkata','YYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
  update public.repair_requests set completion_checklist=p_checklist,completion_note=trim(p_completion_note),completion_receipt_code=v_receipt,status='completed',completed_at=now(),updated_at=now() where id=p_request_id;
  get diagnostics v_count=row_count; return v_count=1;
end; $$;
revoke all on function public.complete_repair_job(uuid,jsonb,text) from public,anon;
grant execute on function public.complete_repair_job(uuid,jsonb,text) to authenticated;
