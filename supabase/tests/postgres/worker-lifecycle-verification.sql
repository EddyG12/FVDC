begin;

insert into auth.users (id) values ('33333333-3333-4333-8333-333333333333');
insert into public.projects (id, owner_id, name)
values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  '33333333-3333-4333-8333-333333333333', 'Worker lifecycle project');

select set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', true);

do $$
declare
  v_run jsonb;
  v_run_id uuid;
  v_task record;
  v_wrong_lease boolean;
  v_recovered integer;
  v_status text;
  v_attempt integer;
begin
  v_run := public.fvdc_create_workflow_run(
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'worker-lifecycle-key-001',
    array['script', 'voice', 'visuals', 'assembly']
  );
  v_run_id := (v_run->>'id')::uuid;

  select * into v_task
  from public.fvdc_worker_claim('ci-worker-a', array['script'], 30);
  if v_task.task_id is null or v_task.attempt_count <> 1 then
    raise exception 'worker did not atomically claim first script task';
  end if;

  if exists (
    select 1 from public.fvdc_worker_claim('ci-worker-b', array['script'], 30)
  ) then
    raise exception 'duplicate worker claim succeeded for a leased task';
  end if;

  select public.fvdc_worker_heartbeat(
    v_task.task_id, 'ci-worker-a', pg_catalog.gen_random_uuid(), 30
  ) into v_wrong_lease;
  if v_wrong_lease then raise exception 'heartbeat accepted an invalid lease token'; end if;

  if not public.fvdc_worker_heartbeat(
    v_task.task_id, 'ci-worker-a', v_task.lease_token, 30
  ) then raise exception 'valid heartbeat did not renew the lease'; end if;

  if public.fvdc_worker_complete(
    v_task.task_id, 'ci-worker-a', pg_catalog.gen_random_uuid(), '{}'::jsonb
  ) then raise exception 'completion accepted an invalid lease token'; end if;

  if public.fvdc_worker_complete(
    v_task.task_id, 'different-worker', v_task.lease_token, '{}'::jsonb
  ) then raise exception 'completion accepted a different worker identity'; end if;

  if not public.fvdc_worker_complete(
    v_task.task_id, 'ci-worker-a', v_task.lease_token, '{"artifact":"script-v1"}'::jsonb
  ) then raise exception 'valid task completion was rejected'; end if;

  select status into v_status from public.workflow_runs where id = v_run_id;
  if v_status <> 'waiting_approval' then
    raise exception 'script completion must pause for human approval';
  end if;

  insert into public.workflow_script_outputs(
    task_id, run_id, owner_id, content, content_version, provider, model,
    input_tokens, output_tokens, estimated_cost_usd
  )
  select id, run_id, owner_id,
    'A verified test script with a title, opening, scene sequence, narration and a closing message.',
    'script-v1', 'openai', 'test-model', 10, 10, 0.001
  from public.workflow_tasks where id = v_task.task_id;

  perform public.fvdc_submit_workflow_approval(v_run_id, 'script', 'script-v1', 'approved', null);

  select * into v_task
  from public.fvdc_worker_claim('ci-worker-a', array['voice'], 30);
  if v_task.task_id is null then raise exception 'approved workflow did not resume'; end if;

  if not public.fvdc_worker_fail(
    v_task.task_id, 'ci-worker-a', v_task.lease_token, 'temporary-provider-error', 1
  ) then raise exception 'valid task failure was not recorded'; end if;

  select status into v_status from public.workflow_tasks where id = v_task.task_id;
  if v_status <> 'retrying' then raise exception 'transient failure was not scheduled for retry'; end if;

  update public.workflow_tasks set available_at = pg_catalog.clock_timestamp() - interval '1 second'
  where id = v_task.task_id;

  select * into v_task
  from public.fvdc_worker_claim('ci-worker-a', array['voice'], 30);
  if v_task.task_id is null or v_task.attempt_count <> 2 then
    raise exception 'retry did not increment attempt count';
  end if;
  if not public.fvdc_worker_complete(v_task.task_id, 'ci-worker-a', v_task.lease_token, '{}'::jsonb) then
    raise exception 'retried task completion failed';
  end if;

  select * into v_task
  from public.fvdc_worker_claim('ci-worker-a', array['visuals'], 30);
  if v_task.task_id is null then raise exception 'visuals task was not claimable in order'; end if;
  perform public.fvdc_worker_complete(v_task.task_id, 'ci-worker-a', v_task.lease_token, '{}'::jsonb);

  select * into v_task
  from public.fvdc_worker_claim('ci-worker-a', array['assembly'], 30);
  if v_task.task_id is null then raise exception 'assembly task was not claimable in order'; end if;
  perform public.fvdc_worker_complete(v_task.task_id, 'ci-worker-a', v_task.lease_token, '{"video":"v1"}'::jsonb);

  select status into v_status from public.workflow_runs where id = v_run_id;
  if v_status <> 'waiting_approval' then raise exception 'assembly must pause for final-video approval'; end if;

  perform public.fvdc_submit_workflow_approval(v_run_id, 'final_video', 'video-v1', 'approved', null);
  select status into v_status from public.workflow_runs where id = v_run_id;
  if v_status <> 'completed' then raise exception 'final-video approval did not complete the production run'; end if;

  perform public.fvdc_submit_workflow_approval(v_run_id, 'publication', 'video-v1', 'approved', 'manual-destination');
  -- Publication approval records consent only; no external publishing is performed.

  -- A second run verifies recovery after a worker dies with an active lease.
  v_run := public.fvdc_create_workflow_run(
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'worker-recovery-key-002',
    array['script', 'assembly']
  );
  v_run_id := (v_run->>'id')::uuid;
  select * into v_task
  from public.fvdc_worker_claim('crashed-worker', array['script'], 30);
  if v_task.task_id is null then raise exception 'recovery fixture task was not claimed'; end if;

  update public.workflow_tasks set locked_until = pg_catalog.clock_timestamp() - interval '1 second'
  where id = v_task.task_id;

  select public.fvdc_worker_recover_expired(10) into v_recovered;
  if v_recovered <> 1 then raise exception 'expired lease was not recovered'; end if;

  select status, attempt_count into v_status, v_attempt
  from public.workflow_tasks where id = v_task.task_id;
  if v_status <> 'retrying' or v_attempt <> 1 then
    raise exception 'expired task was not returned to retry queue';
  end if;

  select status into v_status from public.workflow_runs where id = v_run_id;
  if v_status <> 'queued' then raise exception 'run was not requeued after lease recovery'; end if;
end;
$$;

rollback;
