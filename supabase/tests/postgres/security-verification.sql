begin;

-- Runs only against the disposable PostgreSQL service created by CI.
-- It never reads or connects to the FVDC Supabase project.

do $$
declare
  v_table text;
  v_required_tables text[] := array[
    'workflows', 'workflow_runs', 'workflow_tasks',
    'workflow_events', 'workflow_approvals', 'workflow_idempotency',
    'ai_usage_records', 'ai_usage_alerts', 'workflow_script_outputs',
    'workflow_visual_outputs', 'workflow_video_outputs'
  ];
begin
  foreach v_table in array v_required_tables loop
    if to_regclass('public.' || v_table) is null then
      raise exception 'missing workflow table: %', v_table;
    end if;
    if not exists (
      select 1 from pg_class c
      where c.oid = to_regclass('public.' || v_table)
        and c.relrowsecurity
    ) then
      raise exception 'RLS is not enabled on %', v_table;
    end if;
  end loop;

  if has_function_privilege('anon',
    'public.fvdc_create_workflow_run(uuid,text,text[])', 'EXECUTE') then
    raise exception 'anon must not execute workflow creation RPC';
  end if;
  if has_function_privilege('anon',
    'public.fvdc_submit_workflow_approval(uuid,text,text,text,text)', 'EXECUTE') then
    raise exception 'anon must not execute approval RPC';
  end if;
  if not has_function_privilege('authenticated',
    'public.fvdc_create_workflow_run(uuid,text,text[])', 'EXECUTE') then
    raise exception 'authenticated must execute the legacy workflow creation RPC';
  end if;
  if has_function_privilege('anon',
    'public.fvdc_create_workflow_run(uuid,text,text[],text)', 'EXECUTE') then
    raise exception 'anon must not execute brief workflow creation RPC';
  end if;
  if not has_function_privilege('authenticated',
    'public.fvdc_create_workflow_run(uuid,text,text[],text)', 'EXECUTE') then
    raise exception 'authenticated must execute brief workflow creation RPC';
  end if;

  if has_function_privilege('anon',
    'public.fvdc_worker_get_script_output(uuid)', 'EXECUTE')
    or has_function_privilege('authenticated',
      'public.fvdc_worker_get_script_output(uuid)', 'EXECUTE')
    or has_function_privilege('anon',
      'public.fvdc_worker_save_script_output(uuid,uuid,text,text,text,text,bigint,bigint,numeric,numeric[])', 'EXECUTE')
    or has_function_privilege('authenticated',
      'public.fvdc_worker_save_script_output(uuid,uuid,text,text,text,text,bigint,bigint,numeric,numeric[])', 'EXECUTE') then
    raise exception 'only the dedicated worker role may access worker script persistence RPCs';
  end if;
  if not has_function_privilege('fvdc_worker',
    'public.fvdc_worker_get_script_output(uuid)', 'EXECUTE')
    or not has_function_privilege('fvdc_worker',
      'public.fvdc_worker_save_script_output(uuid,uuid,text,text,text,text,bigint,bigint,numeric,numeric[])', 'EXECUTE') then
    raise exception 'dedicated worker role is missing script persistence privileges';
  end if;

  if has_function_privilege('anon',
    'public.fvdc_worker_save_visual_output(uuid,uuid,text,integer,text,text,text,integer)', 'EXECUTE')
    or has_function_privilege('authenticated',
      'public.fvdc_worker_save_visual_output(uuid,uuid,text,integer,text,text,text,integer)', 'EXECUTE') then
    raise exception 'only the dedicated worker role may save scene images';
  end if;
  if not has_function_privilege('fvdc_worker',
    'public.fvdc_worker_save_visual_output(uuid,uuid,text,integer,text,text,text,integer)', 'EXECUTE') then
    raise exception 'dedicated worker role is missing visual persistence privilege';
  end if;

  if has_function_privilege('anon',
    'public.fvdc_worker_get_approved_script(uuid)', 'EXECUTE')
    or has_function_privilege('authenticated',
      'public.fvdc_worker_get_approved_script(uuid)', 'EXECUTE') then
    raise exception 'only the dedicated worker role may read an approved script';
  end if;
  if not has_function_privilege('fvdc_worker',
    'public.fvdc_worker_get_approved_script(uuid)', 'EXECUTE') then
    raise exception 'dedicated worker role is missing approved script read privilege';
  end if;

  if has_function_privilege('anon',
    'public.fvdc_worker_record_ai_usage(uuid,text,text,text,text,bigint,bigint,numeric,numeric[])', 'EXECUTE')
    or has_function_privilege('authenticated',
      'public.fvdc_worker_record_ai_usage(uuid,text,text,text,text,bigint,bigint,numeric,numeric[])', 'EXECUTE') then
    raise exception 'only the dedicated worker role may record AI usage';
  end if;
  if not has_function_privilege('fvdc_worker',
    'public.fvdc_worker_record_ai_usage(uuid,text,text,text,text,bigint,bigint,numeric,numeric[])', 'EXECUTE') then
    raise exception 'dedicated worker role is missing AI usage recording privilege';
  end if;

  if has_function_privilege('anon',
    'public.fvdc_worker_claim(text,text[],integer)', 'EXECUTE')
    or has_function_privilege('authenticated',
      'public.fvdc_worker_claim(text,text[],integer)', 'EXECUTE') then
    raise exception 'only the dedicated worker role may execute worker claim';
  end if;
  if has_table_privilege('fvdc_worker', 'public.workflow_tasks', 'SELECT')
    or has_table_privilege('fvdc_worker', 'public.workflow_tasks', 'INSERT')
    or has_table_privilege('fvdc_worker', 'public.workflow_tasks', 'UPDATE')
    or has_table_privilege('fvdc_worker', 'public.workflow_tasks', 'DELETE') then
    raise exception 'worker role must use lifecycle functions, not direct task table access';
  end if;
  if not has_function_privilege('fvdc_worker',
    'public.fvdc_worker_claim(text,text[],integer)', 'EXECUTE')
    or not has_function_privilege('fvdc_worker',
      'public.fvdc_worker_heartbeat(uuid,text,uuid,integer)', 'EXECUTE')
    or not has_function_privilege('fvdc_worker',
      'public.fvdc_worker_complete(uuid,text,uuid,jsonb)', 'EXECUTE')
    or not has_function_privilege('fvdc_worker',
      'public.fvdc_worker_fail(uuid,text,uuid,text,integer)', 'EXECUTE')
    or not has_function_privilege('fvdc_worker',
      'public.fvdc_worker_recover_expired(integer)', 'EXECUTE') then
    raise exception 'dedicated worker role is missing lifecycle execution privileges';
  end if;

  if has_table_privilege('authenticated', 'public.workflow_tasks', 'INSERT')
    or has_table_privilege('authenticated', 'public.workflow_tasks', 'UPDATE')
    or has_table_privilege('authenticated', 'public.workflow_events', 'INSERT')
    or has_table_privilege('authenticated', 'public.workflow_approvals', 'INSERT')
    or has_table_privilege('authenticated', 'public.workflow_idempotency', 'SELECT') then
    raise exception 'authenticated has an unexpected direct table privilege';
  end if;
end;
$$;

insert into auth.users (id) values
  ('11111111-1111-4111-8111-111111111111'),
  ('22222222-2222-4222-8222-222222222222');

insert into public.projects (id, owner_id, name)
values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
   '11111111-1111-4111-8111-111111111111', 'Owner A project');

-- Exercise the transactional RPC and its idempotency behavior as the DB owner,
-- while auth.uid() resolves the simulated authenticated identity.
do $$
declare
  v_first jsonb;
  v_second jsonb;
  v_run_id uuid;
  v_conflict_detected boolean := false;
  v_brief_first jsonb;
  v_brief_repeat jsonb;
  v_brief_changed jsonb;
  v_brief_payload jsonb;
  v_usage jsonb;
  v_duplicate_usage jsonb;
  v_second_usage jsonb;
  v_script_task_id uuid;
  v_assembly_task_id uuid;
  v_usage_count integer;
  v_alert_count integer;
  v_null_rejected boolean := false;
  v_approved_script jsonb;
  v_unapproved_script_rejected boolean := false;
  v_rejected_script_rejected boolean := false;
begin
  perform set_config('request.jwt.claim.sub',
    '11111111-1111-4111-8111-111111111111', true);

  -- Production flows cannot omit or reorder the human approval gates.
  begin
    perform public.fvdc_create_workflow_run(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'ci-missing-script-001',
      array['voice', 'assembly'],
      'Create a valid educational video about ocean conservation.'
    );
    raise exception 'SECURITY REGRESSION: workflow without script gate was accepted';
  exception when sqlstate '22023' then
    null;
  end;

  begin
    perform public.fvdc_create_workflow_run(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'ci-missing-assembly-001',
      array['script', 'voice'],
      'Create a valid educational video about ocean conservation.'
    );
    raise exception 'SECURITY REGRESSION: workflow without assembly gate was accepted';
  exception when sqlstate '22023' then
    null;
  end;

  begin
    perform public.fvdc_create_workflow_run(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'ci-reordered-gates-001',
      array['assembly', 'script'],
      'Create a valid educational video about ocean conservation.'
    );
    raise exception 'SECURITY REGRESSION: reordered approval gates were accepted';
  exception when sqlstate '22023' then
    null;
  end;

  v_first := public.fvdc_create_workflow_run(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'ci-idempotency-key-001',
    array['script', 'voice', 'visuals', 'assembly'],
    'Create an educational video about ocean conservation.'
  );
  v_second := public.fvdc_create_workflow_run(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'ci-idempotency-key-001',
    array['script', 'voice', 'visuals', 'assembly'],
    'Create an educational video about ocean conservation.'
  );

  if v_first->>'id' is distinct from v_second->>'id' then
    raise exception 'repeated idempotency key created a second run';
  end if;

  v_brief_first := public.fvdc_create_workflow_run(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'ci-brief-idempotency-01',
    array['script', 'voice', 'visuals', 'assembly'],
    'Create an educational short video about ocean conservation.'
  );
  v_brief_repeat := public.fvdc_create_workflow_run(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'ci-brief-idempotency-01',
    array['script', 'voice', 'visuals', 'assembly'],
    'Create an educational short video about ocean conservation.'
  );
  if v_brief_first->>'id' is distinct from v_brief_repeat->>'id' then
    raise exception 'same brief and idempotency key created a duplicate run';
  end if;

  select payload into v_brief_payload
  from public.workflow_tasks
  where run_id = (v_brief_first->>'id')::uuid and task_type = 'script';
  if v_brief_payload->>'brief' is distinct from
    'Create an educational short video about ocean conservation.' then
    raise exception 'production brief was not persisted on the script task';
  end if;

  v_brief_changed := public.fvdc_create_workflow_run(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'ci-brief-idempotency-01',
    array['script', 'voice', 'visuals', 'assembly'],
    'Create a different educational short video about recycling.'
  );
  if v_brief_first->>'id' = v_brief_changed->>'id' then
    raise exception 'changed brief incorrectly reused the original workflow run';
  end if;

  v_run_id := (v_first->>'id')::uuid;

  select id into v_script_task_id from public.workflow_tasks
  where run_id = v_run_id and task_type = 'script';
  select id into v_assembly_task_id from public.workflow_tasks
  where run_id = v_run_id and task_type = 'assembly';

  insert into public.workflow_script_outputs(
    task_id, run_id, owner_id, content, content_version, provider, model,
    input_tokens, output_tokens, estimated_cost_usd, created_at
  ) values (
    v_script_task_id, v_run_id, '11111111-1111-4111-8111-111111111111',
    'A valid test script with enough content to meet the minimum storage requirement and support review.',
    'script-v1', 'openai', 'test-model', 1, 1, 0, pg_catalog.clock_timestamp()
  );

  insert into public.workflow_visual_outputs(
    task_id, run_id, owner_id, source_script_version, scene_number, heading,
    content_type, file_name, storage_path, file_size_bytes
  ) values (
    v_script_task_id, v_run_id, '11111111-1111-4111-8111-111111111111',
    'script-v1', 1, 'Owner A private scene', 'image/png', 'fvdc-escena-1.png',
    v_run_id::text || '/' || v_script_task_id::text || '/scene-1.png', 24
  );

  begin
    perform public.fvdc_worker_get_approved_script(v_run_id);
  exception when insufficient_privilege then
    v_unapproved_script_rejected := true;
  end;
  if not v_unapproved_script_rejected then
    raise exception 'SECURITY REGRESSION: worker read an unapproved script';
  end if;

  v_usage := public.fvdc_worker_record_ai_usage(
    v_script_task_id, 'script-request-1', 'openai', 'test-model',
    'script_generation', 100, 200, 12.00, array[10, 25, 50]::numeric[]
  );
  if (v_usage->>'inserted')::boolean is distinct from true
    or (v_usage->>'monthlyTotalUsd')::numeric <> 12
    or jsonb_array_length(v_usage->'alertsTriggeredUsd') <> 1
    or v_usage->'alertsTriggeredUsd'->>0 <> '10' then
    raise exception 'first AI usage record or threshold alert was incorrect: %', v_usage;
  end if;

  v_duplicate_usage := public.fvdc_worker_record_ai_usage(
    v_script_task_id, 'script-request-1', 'openai', 'test-model',
    'script_generation', 100, 200, 12.00, array[10, 25, 50]::numeric[]
  );
  if (v_duplicate_usage->>'inserted')::boolean is distinct from false
    or (v_duplicate_usage->>'monthlyTotalUsd')::numeric <> 12 then
    raise exception 'duplicate AI usage request was counted twice: %', v_duplicate_usage;
  end if;

  v_second_usage := public.fvdc_worker_record_ai_usage(
    v_script_task_id, 'script-request-2', 'gemini', 'fallback-model',
    'script_generation_retry', 150, 250, 15.00, array[10, 25, 50]::numeric[]
  );
  if (v_second_usage->>'monthlyTotalUsd')::numeric <> 27
    or jsonb_array_length(v_second_usage->'alertsTriggeredUsd') <> 1
    or v_second_usage->'alertsTriggeredUsd'->>0 <> '25' then
    raise exception 'cumulative AI spend alert was not triggered correctly: %', v_second_usage;
  end if;

  begin
    perform public.fvdc_worker_record_ai_usage(
      v_script_task_id, 'script-request-null', null, 'test-model',
      'script_generation', 1, 1, 0.01, array[10]::numeric[]
    );
  exception when sqlstate '22023' then
    v_null_rejected := true;
  end;
  if not v_null_rejected then
    raise exception 'AI usage RPC accepted a null provider';
  end if;

  select count(*) into v_usage_count from public.ai_usage_records
  where task_id = v_script_task_id;
  select count(*) into v_alert_count from public.ai_usage_alerts
  where owner_id = '11111111-1111-4111-8111-111111111111';
  if v_usage_count <> 2 or v_alert_count <> 2 then
    raise exception 'AI usage idempotency or alert deduplication failed';
  end if;

  begin
    perform public.fvdc_create_workflow_run(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'ci-idempotency-key-001',
      array['script', 'voice', 'visuals', 'assembly'],
      'Create an educational video about ocean conservation.'
    );
  exception when unique_violation then
    v_conflict_detected := true;
  end;

  if not v_conflict_detected then
    raise exception 'same idempotency key with a different payload was accepted';
  end if;

  update public.workflow_runs
  set status = 'waiting_approval'
  where id = v_run_id;

  perform public.fvdc_submit_workflow_approval(
    v_run_id, 'script', 'script-v1', 'approved', null
  );
  v_approved_script := public.fvdc_worker_get_approved_script(v_run_id);
  if v_approved_script->>'content_version' is distinct from 'script-v1'
    or v_approved_script->>'run_id' is distinct from v_run_id::text then
    raise exception 'worker did not receive the exact approved script version';
  end if;
  update public.workflow_runs set status = 'waiting_approval' where id = v_run_id;
  perform public.fvdc_submit_workflow_approval(
    v_run_id, 'script', 'script-v1', 'rejected', null
  );

  -- Rejection must stop the run and revoke the earlier approval.
  if (select status from public.workflow_runs where id = v_run_id) <> 'failed' then
    raise exception 'rejected script did not stop the workflow';
  end if;
  begin
    perform public.fvdc_worker_get_approved_script(v_run_id);
  exception when insufficient_privilege then
    v_rejected_script_rejected := true;
  end;
  if not v_rejected_script_rejected then
    raise exception 'SECURITY REGRESSION: worker read a rejected script version';
  end if;

  -- Even if an operator attempts to reopen the gate, the rejected script
  -- cannot authorize final-video approval.
  update public.workflow_runs set status = 'waiting_approval' where id = v_run_id;
  begin
    perform public.fvdc_submit_workflow_approval(
      v_run_id, 'final_video', 'video-v1', 'approved', null
    );
    raise exception 'SECURITY REGRESSION: rejected script still allowed final-video approval';
  exception when check_violation then
    null;
  end;

  -- A valid script version permits video approval and records its source version.
  -- Publish the next immutable script revision only when the test reaches that revision.
  insert into public.workflow_script_outputs(
    task_id, run_id, owner_id, content, content_version, provider, model,
    input_tokens, output_tokens, estimated_cost_usd, created_at
  ) values (
    v_script_task_id, v_run_id, '11111111-1111-4111-8111-111111111111',
    'A second immutable test script revision with enough content to meet the minimum storage requirement.',
    'script-v2', 'openai', 'test-model', 1, 1, 0, pg_catalog.clock_timestamp()
  );
  update public.workflow_runs set status = 'waiting_approval' where id = v_run_id;
  perform public.fvdc_submit_workflow_approval(
    v_run_id, 'script', 'script-v2', 'approved', null
  );
  insert into public.workflow_video_outputs(
    task_id, run_id, owner_id, source_script_version, content_version,
    content_type, file_name, storage_path, file_size_bytes, duration_seconds
  ) values (
    v_assembly_task_id, v_run_id, '11111111-1111-4111-8111-111111111111',
    'script-v2', pg_catalog.repeat('a', 64), 'video/mp4', 'fvdc-video-final.mp4',
    v_run_id::text || '/' || v_assembly_task_id::text || '/final.mp4', 2048, 1
  );
  update public.workflow_runs set status = 'waiting_approval' where id = v_run_id;
  perform public.fvdc_submit_workflow_approval(
    v_run_id, 'final_video', pg_catalog.repeat('a', 64), 'approved', null
  );

  -- A later rejection of that video must block publication.
  update public.workflow_runs set status = 'waiting_approval' where id = v_run_id;
  perform public.fvdc_submit_workflow_approval(
    v_run_id, 'final_video', pg_catalog.repeat('a', 64), 'rejected', null
  );
  -- Publication decisions are accepted only after the final-video gate has been resolved.
  update public.workflow_runs set status = 'completed' where id = v_run_id;
  begin
    perform public.fvdc_submit_workflow_approval(
      v_run_id, 'publication', 'video-v2', 'approved', 'test-destination'
    );
    raise exception 'SECURITY REGRESSION: rejected video still allowed publication';
  exception when check_violation then
    null;
  end;

  -- Re-approve the persisted v2 video, then verify a newer script invalidates it.
  update public.workflow_runs set status = 'waiting_approval' where id = v_run_id;
  perform public.fvdc_submit_workflow_approval(
    v_run_id, 'final_video', pg_catalog.repeat('a', 64), 'approved', null
  );
  update public.workflow_runs set status = 'waiting_approval' where id = v_run_id;
  insert into public.workflow_script_outputs(
    task_id, run_id, owner_id, content, content_version, provider, model,
    input_tokens, output_tokens, estimated_cost_usd, created_at
  ) values (
    v_script_task_id, v_run_id, '11111111-1111-4111-8111-111111111111',
    'A third immutable test script revision with enough content to meet the minimum storage requirement.',
    'script-v3', 'gemini', 'fallback-model', 1, 1, 0, pg_catalog.clock_timestamp()
  );
  perform public.fvdc_submit_workflow_approval(
    v_run_id, 'script', 'script-v3', 'approved', null
  );
  update public.workflow_runs set status = 'completed' where id = v_run_id;
  begin
    perform public.fvdc_submit_workflow_approval(
      v_run_id, 'publication', pg_catalog.repeat('a', 64), 'approved', 'test-destination'
    );
    raise exception 'SECURITY REGRESSION: publication accepted video based on stale script';
  exception when check_violation then
    null;
  end;
end;
$$;

-- Verify owner isolation through RLS using the authenticated database role.
set local role authenticated;
select set_config('request.jwt.claim.sub',
  '22222222-2222-4222-8222-222222222222', true);

do $$
declare
  v_visible integer;
begin
  select count(*) into v_visible
  from public.projects
  where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

  if v_visible <> 0 then
    raise exception 'RLS leak: user B can read user A project';
  end if;

  select count(*) into v_visible
  from public.ai_usage_records
  where owner_id = '11111111-1111-4111-8111-111111111111';
  if v_visible <> 0 then
    raise exception 'RLS leak: user B can read user A AI usage records';
  end if;

  select count(*) into v_visible
  from public.ai_usage_alerts
  where owner_id = '11111111-1111-4111-8111-111111111111';
  if v_visible <> 0 then
    raise exception 'RLS leak: user B can read user A AI usage alerts';
  end if;

  select count(*) into v_visible
  from public.workflow_script_outputs
  where owner_id = '11111111-1111-4111-8111-111111111111';
  if v_visible <> 0 then
    raise exception 'RLS leak: user B can read user A script outputs';
  end if;

  select count(*) into v_visible
  from public.workflow_visual_outputs
  where owner_id = '11111111-1111-4111-8111-111111111111';
  if v_visible <> 0 then
    raise exception 'RLS leak: user B can read user A scene image metadata';
  end if;

  select count(*) into v_visible
  from public.workflow_video_outputs
  where owner_id = '11111111-1111-4111-8111-111111111111';
  if v_visible <> 0 then
    raise exception 'RLS leak: user B can read user A final video metadata';
  end if;
end;
$$;

reset role;
rollback;
