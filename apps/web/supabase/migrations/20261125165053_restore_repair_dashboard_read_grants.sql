-- Restore client-side reads for repair timelines and participant tools.
-- The existing RLS policies continue to scope each row to its customer,
-- assigned technician, or authorized admin.
grant select (id, repair_request_id, event_type, message, created_at)
  on public.repair_updates to authenticated;
grant select (id, repair_request_id, pricing_mode, labor_amount, parts_amount,
  total_amount, note, status, created_at, decided_at)
  on public.repair_estimates to authenticated;
grant select (id, repair_request_id, object_path, caption, created_at)
  on public.repair_evidence to authenticated;
grant select (id, repair_request_id, author_role, body, created_at)
  on public.repair_messages to authenticated;
grant select (repair_request_id, first_choice, second_choice, note, updated_at)
  on public.repair_visit_preferences to authenticated;
grant select (id, repair_request_id, stars, feedback, created_at)
  on public.repair_ratings to authenticated;
