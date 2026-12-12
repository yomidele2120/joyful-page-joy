-- READ-ONLY security audit. Paste into the Supabase SQL editor and run once; it returns one table of findings.
-- Send the result rows back (no secrets are in it) and each finding can be fixed one by one.
select * from (
  select 'A. table without row security' as issue, c.relname::text as object, 'anyone with the API key can read/write it' as detail
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relkind='r' and not c.relrowsecurity
  union all
  select 'B. row security on, no policies', c.relname, 'nobody but server code can use it (fine if intended)'
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relkind='r' and c.relrowsecurity
      and not exists (select 1 from pg_policy p where p.polrelid=c.oid)
  union all
  select 'C. write policy open to everyone', c.relname, pol.polname || ' (' || case pol.polcmd when 'a' then 'insert' when 'w' then 'update' when 'd' then 'delete' else 'all' end || ')'
    from pg_policy pol join pg_class c on c.oid=pol.polrelid join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and pol.polcmd in ('a','w','d','*')
      and (pg_get_expr(pol.polwithcheck, pol.polrelid) in ('true') or (pol.polcmd in ('w','d','*') and pg_get_expr(pol.polqual, pol.polrelid) = 'true'))
  union all
  select 'D. read policy open to everyone on a sensitive-looking table', c.relname, pol.polname
    from pg_policy pol join pg_class c on c.oid=pol.polrelid join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and pol.polcmd in ('r','*') and pg_get_expr(pol.polqual, pol.polrelid)='true'
      and c.relname ~* '(private|bank|payout|wallet|secret|token|key|document|kyc|session|device|phone|email|address)'
  union all
  select 'E. definer function callable by anonymous visitors', p.oid::regprocedure::text, 'review that it checks auth.uid() itself'
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.prosecdef and has_function_privilege('anon', p.oid, 'execute')
  union all
  select 'F. definer function without fixed search_path', p.oid::regprocedure::text, 'fixed by the hardening migration'
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.prosecdef and not exists (select 1 from unnest(coalesce(p.proconfig,'{}')) c where c like 'search_path=%')
  union all
  select 'G. public storage bucket', b.id, 'anyone with the link can open files in it'
    from storage.buckets b where b.public
  union all
  select 'H. view bypassing row security', c.relname, 'views run as their owner unless security_invoker is set'
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relkind='v' and not coalesce((select option_value='true' from pg_options_to_table(c.reloptions) where option_name='security_invoker'), false)
) f order by 1, 2;
