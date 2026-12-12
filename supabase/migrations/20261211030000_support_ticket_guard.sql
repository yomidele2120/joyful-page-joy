-- Anyone may still send a support ticket, but not a forged one: it must start "open", have no admin reply,
-- and it cannot be written in another person's name. A visitor is also limited to 5 tickets per hour per email.
drop policy if exists "Anyone can submit a support ticket" on public.support_tickets;
create policy "Anyone can submit a support ticket" on public.support_tickets
  for insert to anon, authenticated
  with check (status = 'open' and admin_reply is null and (user_id is null or user_id = auth.uid()));

create or replace function public.limit_support_tickets()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if (select count(*) from public.support_tickets t
        where lower(t.email) = lower(new.email) and t.created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Too many tickets from this email. Please wait an hour and try again.';
  end if;
  return new;
end $$;
revoke execute on function public.limit_support_tickets() from public, anon, authenticated;
drop trigger if exists limit_support_tickets on public.support_tickets;
create trigger limit_support_tickets before insert on public.support_tickets
  for each row execute function public.limit_support_tickets();
