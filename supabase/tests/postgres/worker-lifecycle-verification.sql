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
  v_voice jsonb;
  v_voice_retry jsonb;
  v_test_audio bytea;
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

  v_test_audio := pg_catalog.decode(
    '524946462600000057415645666d74201000000001000100401f0000803e00000200100064617461020000000000',
    'hex'
  );

  begin
    perform public.fvdc_worker_save_voice_output(
      v_task.task_id, pg_catalog.gen_random_uuid(), 'script-v1',
      'fvdc-narracion.wav', 1, v_test_audio
    );
    raise exception 'SECURITY REGRESSION: voice audio accepted an invalid lease';
  exception when insufficient_privilege then
    null;
  end;

  v_voice := public.fvdc_worker_save_voice_output(
    v_task.task_id, v_task.lease_token, 'script-v1',
    'fvdc-narracion.wav', 1, v_test_audio
  );
  v_voice_retry := public.fvdc_worker_save_voice_output(
    v_task.task_id, v_task.lease_token, 'script-v1',
    'fvdc-narracion.wav', 1, v_test_audio
  );
  if v_voice->>'id' is null or v_voice->>'id' <> v_voice_retry->>'id' then
    raise exception 'voice audio persistence is not retry-safe';
  end if;
  if not exists (
    select 1 from public.workflow_voice_outputs
    where task_id = v_task.task_id and run_id = v_run_id
      and owner_id = '33333333-3333-4333-8333-333333333333'
      and source_script_version = 'script-v1'
      and octet_length(audio_bytes) = 46
  ) then
    raise exception 'voice audio was not durably linked to the approved script and workflow';
  end if;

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

  insert into public.workflow_video_outputs(
    task_id, run_id, owner_id, source_script_version, content_version,
    content_type, file_name, storage_path, file_size_bytes, duration_seconds
  ) values (
    v_task.task_id, v_run_id, '33333333-3333-4333-8333-333333333333',
    'script-v1', pg_catalog.repeat('a', 64), 'video/mp4', 'fvdc-video-final.mp4',
    v_run_id::text || '/' || v_task.task_id::text || '/final.mp4', 2048, 1
  );

  begin
    perform public.fvdc_submit_workflow_approval(v_run_id, 'final_video', pg_catalog.repeat('b', 64), 'approved', null);
    raise exception 'SECURITY REGRESSION: unpersisted video hash was approved';
  exception when check_violation then
    null;
  end;

  perform public.fvdc_submit_workflow_approval(v_run_id, 'final_video', pg_catalog.repeat('a', 64), 'approved', null);
  select status into v_status from public.workflow_runs where id = v_run_id;
  if v_status <> 'completed' then raise exception 'final-video approval did not complete the production run'; end if;

  perform public.fvdc_submit_workflow_approval(v_run_id, 'publication', pg_catalog.repeat('a', 64), 'approved', 'manual-destination');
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


-- Rejected scripts stop the run; an explicit revision request creates a new
-- immutable script task before downstream work can resume.
do $revision$
declare
  v_run jsonb;
  v_run_id uuid;
  v_script_task record;
  v_revision jsonb;
  v_revision_task_id uuid;
  v_status text;
  v_position integer;
  v_output_count integer;
begin
  v_run := public.fvdc_create_workflow_run(
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'worker-script-revision-003',
    array['script', 'voice', 'assembly'],
    'Create an educational video script about ocean conservation for young adults.'
  );
  v_run_id := (v_run->>'id')::uuid;

  select * into v_script_task
  from public.fvdc_worker_claim('revision-worker', array['script'], 30);
  if v_script_task.task_id is null then
    raise exception 'initial script task was not claimable';
  end if;

  if not public.fvdc_worker_complete(
    v_script_task.task_id, 'revision-worker', v_script_task.lease_token,
    '{"contentVersion":"script-v1"}'::jsonb
  ) then
    raise exception 'initial script task did not complete';
  end if;

  insert into public.workflow_script_outputs(
    task_id, run_id, owner_id, content, content_version, provider, model,
    input_tokens, output_tokens, estimated_cost_usd
  ) values (
    v_script_task.task_id, v_run_id, '33333333-3333-4333-8333-333333333333',
    'Initial script output for revision lifecycle verification with enough content.',
    'revision-script-v1', 'openai', 'test-model', 10, 20, 0.001
  );

  perform public.fvdc_submit_workflow_approval(
    v_run_id, 'script', 'revision-script-v1', 'rejected', null
  );

  select status into v_status from public.workflow_runs where id = v_run_id;
  if v_status <> 'failed' then
    raise exception 'script rejection did not stop the workflow';
  end if;

  if exists (
    select 1 from public.workflow_tasks
    where run_id = v_run_id and task_type <> 'script' and status <> 'cancelled'
  ) then
    raise exception 'script rejection did not cancel downstream tasks';
  end if;

  v_revision := public.fvdc_request_script_revision(v_run_id);
  v_revision_task_id := (v_revision->>'task_id')::uuid;
  if (v_revision->>'revision')::integer <> 2
    or v_revision->>'status' <> 'pending' then
    raise exception 'explicit revision request returned an invalid revision: %', v_revision;
  end if;

  select position into v_position
  from public.workflow_tasks where id = v_revision_task_id;
  if v_position <> 1 then
    raise exception 'new script revision was not placed before downstream tasks';
  end if;

  select count(*) into v_output_count
  from public.workflow_script_outputs where run_id = v_run_id;
  if v_output_count <> 1 then
    raise exception 'requesting a revision modified or deleted historical script output';
  end if;

  select * into v_script_task
  from public.fvdc_worker_claim('revision-worker', array['script'], 30);
  if v_script_task.task_id <> v_revision_task_id then
    raise exception 'worker did not claim the new script revision first';
  end if;

  if not public.fvdc_worker_complete(
    v_script_task.task_id, 'revision-worker', v_script_task.lease_token,
    '{"contentVersion":"script-v2"}'::jsonb
  ) then
    raise exception 'new script revision did not complete';
  end if;

  insert into public.workflow_script_outputs(
    task_id, run_id, owner_id, content, content_version, provider, model,
    input_tokens, output_tokens, estimated_cost_usd, created_at
  ) values (
    v_script_task.task_id, v_run_id, '33333333-3333-4333-8333-333333333333',
    'Revised script output for revision lifecycle verification with enough content.',
    'revision-script-v2', 'gemini', 'test-model', 12, 22, 0.002,
    pg_catalog.clock_timestamp()
  );

  select status into v_status from public.workflow_runs where id = v_run_id;
  if v_status <> 'waiting_approval' then
    raise exception 'new script revision bypassed its human approval gate';
  end if;

  if exists (
    select 1 from public.fvdc_worker_claim('revision-worker', array['voice'], 30)
  ) then
    raise exception 'downstream task started before fresh script approval';
  end if;

  -- The prior script version must not be approvable once a newer revision exists.
  begin
    perform public.fvdc_submit_workflow_approval(
      v_run_id, 'script', 'revision-script-v1', 'approved', null
    );
    raise exception 'SECURITY REGRESSION: stale script version was approved';
  exception when check_violation then
    null;
  end;

  perform public.fvdc_submit_workflow_approval(
    v_run_id, 'script', 'revision-script-v2', 'approved', null
  );

  select status into v_status from public.workflow_runs where id = v_run_id;
  if v_status <> 'queued' then
    raise exception 'fresh explicit approval did not resume the workflow';
  end if;

  if exists (
    select 1 from public.workflow_tasks
    where run_id = v_run_id and task_type <> 'script' and status <> 'pending'
  ) then
    raise exception 'downstream tasks were not safely re-queued after new approval';
  end if;

  select count(*) into v_output_count
  from public.workflow_script_outputs where run_id = v_run_id;
  if v_output_count <> 2 then
    raise exception 'script revisions were not preserved as immutable outputs';
  end if;
end;
$revision$;

rollback;
