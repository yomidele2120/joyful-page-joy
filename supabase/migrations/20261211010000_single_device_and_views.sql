-- 1) One device at a time: the newest sign-in owns the account, older devices are signed out by the app.
create table if not exists public.active_devices (
  user_id uuid primary key references auth.users(id) on delete cascade,
  device_id text not null check (length(device_id) between 8 and 80),
  signed_in_at timestamptz not null default now()
);
alter table public.active_devices enable row level security;
drop policy if exists "Own device row" on public.active_devices;
create policy "Own device row" on public.active_devices for select to authenticated using (user_id = auth.uid());
-- no insert/update/delete policies: only claim_device() below can write.
revoke all on public.active_devices from anon, authenticated;
grant select on public.active_devices to authenticated;

create or replace function public.claim_device(_device text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if _device is null or length(_device) not between 8 and 80 then raise exception 'Bad device id'; end if;
  insert into public.active_devices(user_id, device_id, signed_in_at) values (auth.uid(), _device, now())
  on conflict (user_id) do update set device_id = excluded.device_id, signed_in_at = now();
end $$;

create or replace function public.device_is_current(_device text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select d.device_id = _device from public.active_devices d where d.user_id = auth.uid()), true);
$$;

revoke all on function public.claim_device(text), public.device_is_current(text) from public, anon;
grant execute on function public.claim_device(text), public.device_is_current(text) to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='active_devices') then
    alter publication supabase_realtime add table public.active_devices;
  end if;
end $$;

-- 2) What each signed-in person has looked at, so recommendations follow them across devices.
create table if not exists public.product_views (
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  views int not null default 1,
  last_viewed_at timestamptz not null default now(),
  primary key (user_id, product_id)
);
create index if not exists product_views_user_recent on public.product_views(user_id, last_viewed_at desc);
alter table public.product_views enable row level security;
drop policy if exists "Own views" on public.product_views;
create policy "Own views" on public.product_views for select to authenticated using (user_id = auth.uid());
revoke all on public.product_views from anon, authenticated;
grant select on public.product_views to authenticated;

create or replace function public.record_product_view(_product uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or _product is null then return; end if;
  insert into public.product_views(user_id, product_id) values (auth.uid(), _product)
  on conflict (user_id, product_id) do update set views = public.product_views.views + 1, last_viewed_at = now();
  -- keep only the latest 60 per person
  delete from public.product_views v where v.user_id = auth.uid() and v.product_id in (
    select product_id from public.product_views where user_id = auth.uid() order by last_viewed_at desc offset 60);
exception when foreign_key_violation then null;
end $$;
revoke all on function public.record_product_view(uuid) from public, anon;
grant execute on function public.record_product_view(uuid) to authenticated;
