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

  if has_function_privilege('anon',
    'public.fvdc_validate_script_approval_version()', 'EXECUTE')
    or has_function_privilege('authenticated',
      'public.fvdc_validate_script_approval_version()', 'EXECUTE') then
    raise exception 'API roles must not execute the script-version trigger function directly';
  end if;

  if has_function_privilege('anon',
    'public.fvdc_advance_workflow_after_approval()', 'EXECUTE')
    or has_function_privilege('authenticated',
      'public.fvdc_advance_workflow_after_approval()', 'EXECUTE') then
    raise exception 'API roles must not execute the workflow-advance trigger function directly';
  end if;

  if has_function_privilege('anon',
    'public.fvdc_validate_final_video_approval()', 'EXECUTE')
    or has_function_privilege('authenticated',
      'public.fvdc_validate_final_video_approval()', 'EXECUTE') then
    raise exception 'API roles must not execute the final-video approval trigger directly';
  end if;

  if not has_function_privilege('postgres',
    'public.fvdc_validate_final_video_approval()', 'EXECUTE') then
    raise exception 'database owner must retain final-video trigger function access';
  end if;

  if not has_function_privilege('postgres',
    'public.fvdc_validate_script_approval_version()', 'EXECUTE')
    or not has_function_privilege('postgres',
      'public.fvdc_advance_workflow_after_approval()', 'EXECUTE') then
    raise exception 'database owner must retain trigger function ownership access';
  end if;
end;
$$;
