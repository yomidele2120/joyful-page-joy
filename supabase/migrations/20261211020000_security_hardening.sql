-- Conservative hardening. Nothing here removes access the site relies on.

-- 1) Nobody can change roles from the browser unless they are an admin. Server functions (register_supplier etc.)
--    run as the table owner and are still allowed. This closes the old "Users can insert own vendor role" policy.
-- (Deliberately NOT security definer: it must see who is really calling.)
create or replace function public.guard_user_roles()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if current_user in ('anon', 'authenticated') and not public.has_role(auth.uid(), 'admin') then
    raise exception 'Roles can only be changed by an administrator';
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists guard_user_roles on public.user_roles;
create trigger guard_user_roles before insert or update or delete on public.user_roles
  for each row execute function public.guard_user_roles();
drop policy if exists "Users can insert own vendor role" on public.user_roles;

-- 2) A log of every role change (who, what, when). Only admins can read it.
create table if not exists public.security_events (
  id bigserial primary key,
  at timestamptz not null default now(),
  actor uuid,
  action text not null,
  detail jsonb
);
alter table public.security_events enable row level security;
drop policy if exists "Admins read security events" on public.security_events;
create policy "Admins read security events" on public.security_events for select to authenticated using (public.has_role(auth.uid(), 'admin'));
revoke all on public.security_events from anon, authenticated;
grant select on public.security_events to authenticated;

create or replace function public.log_role_change()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.security_events(actor, action, detail)
  values (auth.uid(), 'role_' || lower(tg_op), jsonb_build_object('user_id', coalesce(new.user_id, old.user_id), 'role', coalesce(new.role, old.role)::text));
  return coalesce(new, old);
end $$;
drop trigger if exists log_role_change on public.user_roles;
create trigger log_role_change after insert or update or delete on public.user_roles
  for each row execute function public.log_role_change();

-- 3) Trigger functions never need to be called from the browser.
do $$ declare r record; begin
  for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prorettype = 'pg_catalog.trigger'::regtype loop
    execute format('revoke execute on function %s from public, anon, authenticated', r.sig);
  end loop;
end $$;

-- 4) Every SECURITY DEFINER function gets a fixed search_path (stops look-alike objects hijacking it).
do $$ declare r record; begin
  for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prosecdef
             and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%') loop
    execute format('alter function %s set search_path = public, extensions, pg_temp', r.sig);
  end loop;
end $$;
