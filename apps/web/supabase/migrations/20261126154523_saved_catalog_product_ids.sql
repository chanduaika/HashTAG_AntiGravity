alter table public.saved_laptops
  drop constraint if exists saved_laptops_product_id_check;

alter table public.saved_laptops
  add constraint saved_laptops_product_id_check
  check (
    product_id in ('basic', 'median', 'codeone', 'power', 'ultrapower', 'workline')
    or product_id ~ '^guide-(00[1-9]|0[1-9][0-9]|100)$'
  );
