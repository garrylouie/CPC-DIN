-- Rows saved in one batch get distinct updated_at values, so the pull cursor never skips a row.
create or replace function public.touch() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if new.edited_at < old.edited_at then return null; end if;
    new.created_by := old.created_by; new.created_at := old.created_at;
  end if;
  new.updated_at := clock_timestamp();
  return new;
end $$;
