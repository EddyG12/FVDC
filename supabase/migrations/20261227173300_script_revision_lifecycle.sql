-- Safe script revision lifecycle. This migration depends on the script output and approval gate
-- introduced by 20261227173200_script_generation_and_approval_gate.sql.

create or replace function public.fvdc_validate_script_approval_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_latest_version text;
begin
  if new.approval_type = 'script' then
    select o.content_version into v_latest_version
    from public.workflow_script_outputs o
    where o.run_id = new.run_id and o.owner_id = new.owner_id
    order by o.created_at desc, o.id desc
    limit 1;

    if v_latest_version is null or v_latest_version <> new.content_version then
      raise exception 'script_version_not_latest' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists workflow_script_approval_version on public.workflow_approvals;
create trigger workflow_script_approval_version
  before insert on public.workflow_approvals
  for each row execute function public.fvdc_validate_script_approval_version();

-- Replace both historical after-insert triggers with one deterministic transition.
drop trigger if exists workflow_approval_sync_run on public.workflow_approvals;
drop trigger if exists workflow_approval_advances_run on public.workflow_approvals;

create or replace function public.fvdc_advance_workflow_after_approval()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.approval_type not in ('script', 'final_video') then
    return new;
  end if;

  if new.decision = 'rejected' then
    -- Revoke every outstanding lease so a running worker cannot persist or complete.
    update public.workflow_tasks
    set status = 'cancelled',
        locked_until = null,
        worker_id = null,
        lease_token = null,
        last_heartbeat_at = null
    where run_id = new.run_id
      and status in ('pending', 'retrying', 'running');

    update public.workflow_runs
    set status = 'failed'
    where id = new.run_id and owner_id = new.owner_id;

    insert into public.workflow_events(run_id, owner_id, event_type, payload)
    values (new.run_id, new.owner_id, 'workflow.approval_rejected',
      pg_catalog.jsonb_build_object(
        'approval_type', new.approval_type,
        'content_version', new.content_version
      ));
  elsif new.decision = 'approved' and new.approval_type = 'script' then
    -- Downstream work remains blocked until the exact new script version is approved.
    update public.workflow_tasks
    set status = 'pending',
        attempt_count = 0,
        available_at = pg_catalog.clock_timestamp(),
        locked_until = null,
        worker_id = null,
        lease_token = null,
        last_heartbeat_at = null,
        completed_at = null,
        result = null,
        last_error = null
    where run_id = new.run_id and status = 'cancelled' and task_type <> 'script';

    update public.workflow_runs
    set status = 'queued'
    where id = new.run_id and owner_id = new.owner_id;

    insert into public.workflow_events(run_id, owner_id, event_type, payload)
    values (new.run_id, new.owner_id, 'workflow.script_approved',
      pg_catalog.jsonb_build_object('content_version', new.content_version));
  elsif new.decision = 'approved' and new.approval_type = 'final_video' then
    update public.workflow_runs
    set status = 'completed'
    where id = new.run_id and owner_id = new.owner_id;

    insert into public.workflow_events(run_id, owner_id, event_type, payload)
    values (new.run_id, new.owner_id, 'workflow.final_video_approved',
      pg_catalog.jsonb_build_object('content_version', new.content_version));
  end if;

  return new;
end;
$$;

create trigger workflow_approval_advances_run
  after insert on public.workflow_approvals
  for each row execute function public.fvdc_advance_workflow_after_approval();

-- A revision creates a new script task, preserving every previous task and script output.
-- It is callable only by the authenticated owner after the latest script version was rejected.
create or replace function public.fvdc_request_script_revision(p_run_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_run public.workflow_runs%rowtype;
  v_original public.workflow_tasks%rowtype;
  v_latest_decision text;
  v_revision integer;
  v_new_task public.workflow_tasks%rowtype;
begin
  if v_owner is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_run_id::text || ':script-revision', 0)
  );

  select * into v_run
  from public.workflow_runs
  where id = p_run_id and owner_id = v_owner
  for update;

  if not found or v_run.status <> 'failed' then
    raise exception 'workflow_not_ready_for_script_revision' using errcode = '23514';
  end if;

  select a.decision into v_latest_decision
  from public.workflow_approvals a
  where a.run_id = p_run_id and a.owner_id = v_owner
    and a.approval_type = 'script'
  order by a.decided_at desc, a.id desc
  limit 1;

  if v_latest_decision is distinct from 'rejected' then
    raise exception 'latest_script_decision_must_be_rejected' using errcode = '23514';
  end if;

  select * into v_original
  from public.workflow_tasks
  where run_id = p_run_id and task_type = 'script'
  order by position asc, created_at asc
  limit 1;

  if not found or coalesce(trim(v_original.payload->>'brief'), '') = '' then
    raise exception 'script_task_brief_not_found' using errcode = '23514';
  end if;

  select count(*)::integer + 1 into v_revision
  from public.workflow_tasks
  where run_id = p_run_id and task_type = 'script';

  -- Move all existing tasks out of the unique position range before shifting them.
  update public.workflow_tasks
  set position = position + 1000000
  where run_id = p_run_id;

  update public.workflow_tasks
  set position = position - 999999
  where run_id = p_run_id;

  insert into public.workflow_tasks(
    run_id, owner_id, task_type, position, status, attempt_count, max_attempts, payload
  ) values (
    p_run_id, v_owner, 'script', 1, 'pending', 0,
    v_original.max_attempts,
    v_original.payload || pg_catalog.jsonb_build_object('revision', v_revision)
  )
  returning * into v_new_task;

  -- Reset downstream tasks, but keep all historical script task rows and outputs immutable.
  update public.workflow_tasks
  set status = 'pending',
      attempt_count = 0,
      available_at = pg_catalog.clock_timestamp(),
      locked_until = null,
      worker_id = null,
      lease_token = null,
      last_heartbeat_at = null,
      completed_at = null,
      result = null,
      last_error = null
  where run_id = p_run_id
    and task_type <> 'script';

  update public.workflow_runs
  set status = 'queued'
  where id = p_run_id and owner_id = v_owner;

  insert into public.workflow_events(run_id, owner_id, event_type, payload)
  values (p_run_id, v_owner, 'workflow.script_revision_requested',
    pg_catalog.jsonb_build_object(
      'task_id', v_new_task.id,
      'revision', v_revision
    ));

  return pg_catalog.jsonb_build_object(
    'run_id', p_run_id,
    'task_id', v_new_task.id,
    'revision', v_revision,
    'status', v_new_task.status
  );
end;
$$;

revoke all on function public.fvdc_request_script_revision(uuid) from public, anon;
grant execute on function public.fvdc_request_script_revision(uuid) to authenticated;
