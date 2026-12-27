-- Run only against the disposable PostgreSQL database in CI.
do $$
begin
  if has_function_privilege('anon',
    'public.fvdc_sync_run_after_approval()', 'EXECUTE') then
    raise exception 'anon must not execute the approval trigger function directly';
  end if;

  if has_function_privilege('authenticated',
    'public.fvdc_sync_run_after_approval()', 'EXECUTE') then
    raise exception 'authenticated must not execute the approval trigger function directly';
  end if;

  if not has_function_privilege('postgres',
    'public.fvdc_sync_run_after_approval()', 'EXECUTE') then
    raise exception 'database owner must retain trigger function ownership access';
  end if;
end;
$$;
