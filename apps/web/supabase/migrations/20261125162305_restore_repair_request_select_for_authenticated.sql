-- Restore the columns needed by customer tickets, the assigned-technician
-- workspace, and admin service operations. Row-level policies still decide
-- which repair rows each authenticated role can read.
grant select (
  id, ticket_number, customer_id, laptop_model, serial_number, issue_type,
  description, service_base, customer_phone, address_line1, address_line2,
  landmark, city, state, postal_code, status, assigned_technician_id,
  accepted_at, editable_until, visit_at, created_at, updated_at, completed_at
) on public.repair_requests to authenticated;
