-- A) "Download my data" and "Delete my account" requests (Nigeria Data Protection Act: access and erasure rights).
create table if not exists public.data_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('delete')),
  reason text check (reason is null or char_length(reason) <= 1000),
  status text not null default 'open' check (status in ('open','done','declined')),
  created_at timestamptz not null default now(),
  handled_at timestamptz,
  handled_by uuid
);
create unique index if not exists data_requests_one_open on public.data_requests(user_id, kind) where status = 'open';
alter table public.data_requests enable row level security;
revoke all on public.data_requests from anon, authenticated;
grant select on public.data_requests to authenticated;
drop policy if exists "Read own or admin" on public.data_requests;
create policy "Read own or admin" on public.data_requests for select to authenticated
  using (user_id = auth.uid() or public.has_role(auth.uid(), 'admin'));

create or replace function public.request_account_deletion(_reason text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  insert into public.data_requests(user_id, kind, reason) values (auth.uid(), 'delete', left(_reason, 1000))
  on conflict (user_id, kind) where status = 'open' do nothing;
  insert into public.admin_audit_logs(actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'deletion_requested', 'user', auth.uid()::text, '{}'::jsonb);
end $$;

create or replace function public.admin_handle_data_request(_id uuid, _status text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Admins only'; end if;
  if _status not in ('done','declined') then raise exception 'Bad status'; end if;
  update public.data_requests set status = _status, handled_at = now(), handled_by = auth.uid() where id = _id;
  insert into public.admin_audit_logs(actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'data_request_' || _status, 'data_request', _id::text, '{}'::jsonb);
end $$;

-- Everything the signed-in person owns, as one JSON file. Looks at every public table that has a user_id column,
-- except tables that hold login keys or tokens.
create or replace function public.export_my_data()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; part jsonb; result jsonb := '{}'::jsonb; me uuid := auth.uid();
begin
  if me is null then raise exception 'Not signed in'; end if;
  result := jsonb_build_object('exported_at', now(), 'account', (select jsonb_build_object('id', u.id, 'email', u.email, 'created_at', u.created_at) from auth.users u where u.id = me));
  for r in
    select c.table_name from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
    where c.table_schema = 'public' and c.column_name = 'user_id'
      and c.table_name not in ('vendor_tiktok_tokens','tiktok_oauth_states','push_subscriptions','active_devices','user_roles','data_requests')
    order by c.table_name
  loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from (select * from public.%I where user_id = $1 limit 5000) x', r.table_name) into part using me;
    if part <> '[]'::jsonb then result := result || jsonb_build_object(r.table_name, part); end if;
  end loop;
  return result;
end $$;

revoke all on function public.request_account_deletion(text), public.admin_handle_data_request(uuid, text), public.export_my_data() from public, anon;
grant execute on function public.request_account_deletion(text), public.admin_handle_data_request(uuid, text), public.export_my_data() to authenticated;

-- B) Admin log of the changes that matter most (money, approvals, prices).
create or replace function public.log_sensitive_change()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare rid text; changed text[];
begin
  rid := coalesce(to_jsonb(new)->>'id', to_jsonb(old)->>'id');
  if tg_op = 'UPDATE' then
    select array_agg(k) into changed from jsonb_object_keys(to_jsonb(new)) k where to_jsonb(new)->k is distinct from to_jsonb(old)->k and k not in ('updated_at');
    if changed is null then return new; end if;
  end if;
  insert into public.admin_audit_logs(actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), lower(tg_op), tg_table_name, rid, jsonb_build_object('changed', coalesce(changed, '{}'::text[]), 'role', current_user));
  return coalesce(new, old);
end $$;
revoke execute on function public.log_sensitive_change() from public, anon, authenticated;

do $$ declare t text; begin
  foreach t in array array['payouts','vendors','bnpl_transactions','ad_wallet_settings','marketplace_settings','plan_catalog','subscription_plans','platform_subscriptions','ad_boost_packages','external_ad_pricing','external_ad_pricing_settings'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists log_sensitive_change on public.%I', t);
      execute format('create trigger log_sensitive_change after insert or update or delete on public.%I for each row execute function public.log_sensitive_change()', t);
    end if;
  end loop;
end $$;
