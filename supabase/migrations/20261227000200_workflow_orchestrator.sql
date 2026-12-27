-- FVDC workflow orchestration foundation.
-- Apply only to the dedicated FVDC Supabase project after separate explicit approval.

create table if not exists public.workflows (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  status text not null default 'active' check (status in ('active', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.workflow_runs (
  id uuid primary key default gen_random_uuid(),
  workflow_id uuid not null references public.workflows(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'queued' check (status in ('queued', 'running', 'waiting_approval', 'completed', 'failed', 'cancelled')),
  correlation_id uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.workflow_tasks (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.workflow_runs(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  task_type text not null check (char_length(task_type) between 1 and 80),
  position integer not null check (position > 0),
  status text not null default 'pending' check (status in ('pending', 'running', 'retrying', 'completed', 'failed', 'cancelled')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  max_attempts integer not null default 3 check (max_attempts between 1 and 5),
  available_at timestamptz not null default now(),
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (run_id, position)
);

create table if not exists public.workflow_events (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.workflow_runs(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null check (char_length(event_type) between 1 and 100),
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.workflow_approvals (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.workflow_runs(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  approval_type text not null check (approval_type in ('script', 'final_video', 'publication')),
  content_version text not null check (char_length(content_version) between 1 and 160),
  destination text,
  source_script_version text,
  decision text not null default 'pending' check (decision in ('pending', 'approved', 'rejected')),
  decided_by uuid references auth.users(id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  check (approval_type <> 'publication' or destination is not null)
);

alter table public.workflow_approvals
  add column if not exists source_script_version text;

create table if not exists public.workflow_idempotency (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 160),
  request_hash text not null,
  run_id uuid not null references public.workflow_runs(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (owner_id, idempotency_key)
);

create index if not exists workflows_project_created_idx on public.workflows(project_id, created_at desc);
create index if not exists workflow_runs_owner_created_idx on public.workflow_runs(owner_id, created_at desc);
create index if not exists workflow_tasks_claim_idx on public.workflow_tasks(status, available_at, created_at);
create index if not exists workflow_events_run_created_idx on public.workflow_events(run_id, created_at);
create index if not exists workflow_approvals_run_created_idx on public.workflow_approvals(run_id, created_at);

create or replace function public.fvdc_set_updated_at()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists workflows_set_updated_at on public.workflows;
create trigger workflows_set_updated_at before update on public.workflows
for each row execute function public.fvdc_set_updated_at();
drop trigger if exists workflow_runs_set_updated_at on public.workflow_runs;
create trigger workflow_runs_set_updated_at before update on public.workflow_runs
for each row execute function public.fvdc_set_updated_at();
drop trigger if exists workflow_tasks_set_updated_at on public.workflow_tasks;
create trigger workflow_tasks_set_updated_at before update on public.workflow_tasks
for each row execute function public.fvdc_set_updated_at();

alter table public.workflows enable row level security;
alter table public.workflow_runs enable row level security;
alter table public.workflow_tasks enable row level security;
alter table public.workflow_events enable row level security;
alter table public.workflow_approvals enable row level security;
alter table public.workflow_idempotency enable row level security;

create policy workflows_owner_all on public.workflows for all to authenticated
using ((select auth.uid()) = owner_id)
with check ((select auth.uid()) = owner_id);
create policy workflow_runs_owner_all on public.workflow_runs for all to authenticated
using ((select auth.uid()) = owner_id)
with check ((select auth.uid()) = owner_id);
create policy workflow_tasks_owner_all on public.workflow_tasks for all to authenticated
using ((select auth.uid()) = owner_id)
with check ((select auth.uid()) = owner_id);
create policy workflow_events_owner_select on public.workflow_events for select to authenticated
using ((select auth.uid()) = owner_id);
create policy workflow_approvals_owner_all on public.workflow_approvals for all to authenticated
using ((select auth.uid()) = owner_id)
with check ((select auth.uid()) = owner_id);
create policy workflow_idempotency_owner_all on public.workflow_idempotency for all to authenticated
using ((select auth.uid()) = owner_id)
with check ((select auth.uid()) = owner_id);

grant select on public.workflows to authenticated;
grant select on public.workflow_runs to authenticated;
grant select on public.workflow_tasks to authenticated;
grant select on public.workflow_events to authenticated;
grant select on public.workflow_approvals to authenticated;

-- One database transaction creates the workflow, run, ordered tasks, event and idempotency record.
create or replace function public.fvdc_create_workflow_run(
  p_project_id uuid,
  p_idempotency_key text,
  p_stages text[]
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_hash text;
  v_existing public.workflow_idempotency%rowtype;
  v_workflow_id uuid;
  v_run public.workflow_runs%rowtype;
  v_stage text;
  v_position integer := 0;
begin
  if v_owner is null then raise exception 'authentication_required' using errcode = '42501'; end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 160 then
    raise exception 'invalid_idempotency_key' using errcode = '22023';
  end if;
  if p_stages is null or cardinality(p_stages) < 2 or cardinality(p_stages) > 4 then
    raise exception 'invalid_workflow_stages' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_stages) s where s not in ('script', 'voice', 'visuals', 'assembly')) then
    raise exception 'unsupported_workflow_stage' using errcode = '22023';
  end if;
  if p_stages[1] <> 'script'
    or p_stages[cardinality(p_stages)] <> 'assembly' then
    raise exception 'workflow_requires_script_and_assembly_gates' using errcode = '22023';
  end if;
  if array_position(p_stages, 'voice') is not null
    and array_position(p_stages, 'visuals') is not null
    and array_position(p_stages, 'voice') > array_position(p_stages, 'visuals') then
    raise exception 'workflow_stage_order_invalid' using errcode = '22023';
  end if;
  if (select count(distinct s) from unnest(p_stages) s) <> cardinality(p_stages) then
    raise exception 'duplicate_workflow_stage' using errcode = '22023';
  end if;
  if not exists (select 1 from public.projects p where p.id = p_project_id and p.owner_id = v_owner) then
    raise exception 'project_not_found' using errcode = 'P0002';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_owner::text || ':' || p_idempotency_key, 0)
  );
  v_hash := md5(p_project_id::text || ':' || array_to_string(p_stages, ','));
  select * into v_existing from public.workflow_idempotency
    where owner_id = v_owner and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.request_hash <> v_hash then
      raise exception 'idempotency_key_conflict' using errcode = '23505';
    end if;
    select * into v_run from public.workflow_runs where id = v_existing.run_id;
    return to_jsonb(v_run);
  end if;

  insert into public.workflows(project_id, owner_id, name)
  values (p_project_id, v_owner, 'Content production workflow')
  returning id into v_workflow_id;

  insert into public.workflow_runs(workflow_id, project_id, owner_id)
  values (v_workflow_id, p_project_id, v_owner)
  returning * into v_run;

  foreach v_stage in array p_stages loop
    v_position := v_position + 1;
    insert into public.workflow_tasks(run_id, owner_id, task_type, position)
    values (v_run.id, v_owner, v_stage, v_position);
  end loop;

  insert into public.workflow_events(run_id, owner_id, event_type, payload)
  values (v_run.id, v_owner, 'workflow.created',
    jsonb_build_object('stages', to_jsonb(p_stages), 'status', 'queued'));

  insert into public.workflow_idempotency(owner_id, idempotency_key, request_hash, run_id)
  values (v_owner, p_idempotency_key, v_hash, v_run.id);

  return to_jsonb(v_run);
end;
$$;

-- Approval decisions are bound to a specific content version and never trigger publication.
create or replace function public.fvdc_submit_workflow_approval(
  p_run_id uuid,
  p_approval_type text,
  p_content_version text,
  p_decision text,
  p_destination text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_approval public.workflow_approvals%rowtype;
  v_script_version text;
  v_latest_decision text;
begin
  if v_owner is null then raise exception 'authentication_required' using errcode = '42501'; end if;
  if p_approval_type not in ('script', 'final_video', 'publication') then
    raise exception 'invalid_approval_type' using errcode = '22023';
  end if;
  if p_decision not in ('approved', 'rejected') then
    raise exception 'invalid_approval_decision' using errcode = '22023';
  end if;
  if p_content_version is null or char_length(p_content_version) not between 1 and 160 then
    raise exception 'invalid_content_version' using errcode = '22023';
  end if;
  if p_approval_type = 'publication' and coalesce(trim(p_destination), '') = '' then
    raise exception 'publication_destination_required' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.workflow_runs r
    where r.id = p_run_id and r.owner_id = v_owner
      and (
        (p_approval_type in ('script', 'final_video') and r.status = 'waiting_approval')
        or (p_approval_type = 'publication' and r.status = 'completed')
      )
  ) then
    raise exception 'workflow_not_at_approval_gate' using errcode = 'P0002';
  end if;
  -- Serialize decisions for this run so concurrent approvals cannot bypass ordering.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_run_id::text || ':approval', 0)
  );

  if p_approval_type = 'final_video' then
    select a.content_version, a.decision
      into v_script_version, v_latest_decision
    from public.workflow_approvals a
    where a.run_id = p_run_id and a.owner_id = v_owner
      and a.approval_type = 'script'
    order by a.decided_at desc, a.id desc
    limit 1;

    if v_latest_decision is distinct from 'approved' then
      raise exception 'script_approval_required' using errcode = '23514';
    end if;
  end if;

  if p_approval_type = 'publication' then
    select a.decision, a.source_script_version
      into v_latest_decision, v_script_version
    from public.workflow_approvals a
    where a.run_id = p_run_id and a.owner_id = v_owner
      and a.approval_type = 'final_video'
      and a.content_version = p_content_version
    order by a.decided_at desc, a.id desc
    limit 1;

    if v_latest_decision is distinct from 'approved' then
      raise exception 'final_video_approval_required' using errcode = '23514';
    end if;

    if not exists (
      select 1 from public.workflow_approvals s
      where s.run_id = p_run_id and s.owner_id = v_owner
        and s.approval_type = 'script'
        and s.content_version = v_script_version
        and s.decision = 'approved'
        and s.id = (
          select s2.id from public.workflow_approvals s2
          where s2.run_id = p_run_id and s2.owner_id = v_owner
            and s2.approval_type = 'script'
          order by s2.decided_at desc, s2.id desc limit 1
        )
    ) then
      raise exception 'source_script_approval_required' using errcode = '23514';
    end if;
  end if;

  insert into public.workflow_approvals(
    run_id, owner_id, approval_type, content_version, destination,
    source_script_version, decision, decided_by, decided_at
  ) values (
    p_run_id, v_owner, p_approval_type, p_content_version, p_destination,
    case when p_approval_type = 'final_video' then v_script_version else null end,
    p_decision, v_owner, clock_timestamp()
  ) returning * into v_approval;

  insert into public.workflow_events(run_id, owner_id, event_type, payload)
  values (p_run_id, v_owner, 'approval.decided',
    jsonb_build_object('approval_type', p_approval_type, 'content_version', p_content_version,
      'decision', p_decision, 'destination', p_destination));

  return to_jsonb(v_approval);
end;
$$;

revoke all on function public.fvdc_create_workflow_run(uuid, text, text[]) from public, anon;
grant execute on function public.fvdc_create_workflow_run(uuid, text, text[]) to authenticated;
revoke all on function public.fvdc_submit_workflow_approval(uuid, text, text, text, text) from public, anon;
grant execute on function public.fvdc_submit_workflow_approval(uuid, text, text, text, text) to authenticated;


-- Persistent worker lifecycle. The dedicated role is NOLOGIN; a separate login
-- can be provisioned by an administrator and granted membership after review.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'fvdc_worker') then
    create role fvdc_worker nologin;
  end if;
end;
$$;

alter table public.workflow_tasks
  add column if not exists payload jsonb not null default '{}'::jsonb,
  add column if not exists result jsonb,
  add column if not exists worker_id text,
  add column if not exists lease_token uuid,
  add column if not exists last_heartbeat_at timestamptz,
  add column if not exists completed_at timestamptz,
  add column if not exists last_error text;

create index if not exists workflow_tasks_lease_idx
  on public.workflow_tasks(status, locked_until)
  where status = 'running';

create or replace function public.fvdc_worker_claim(
  p_worker_id text,
  p_supported_types text[],
  p_lease_seconds integer default 60
)
returns table (
  task_id uuid, run_id uuid, task_type text, task_position integer,
  attempt_count integer, max_attempts integer, lease_token uuid,
  payload jsonb
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_task public.workflow_tasks%rowtype;
  v_token uuid;
begin
  if session_user <> 'postgres'
    and not pg_catalog.pg_has_role(session_user, 'fvdc_worker', 'member') then
    raise exception 'worker_role_required' using errcode = '42501';
  end if;
  if coalesce(trim(p_worker_id), '') = '' or char_length(p_worker_id) > 120
    or p_supported_types is null or cardinality(p_supported_types) = 0
    or p_lease_seconds not between 15 and 3600 then
    raise exception 'invalid_worker_claim_arguments' using errcode = '22023';
  end if;

  select t.* into v_task
  from public.workflow_tasks t
  join public.workflow_runs r on r.id = t.run_id
  where t.status in ('pending', 'retrying')
    and t.available_at <= pg_catalog.clock_timestamp()
    and t.attempt_count < t.max_attempts
    and r.status in ('queued', 'running')
    and t.task_type = any(p_supported_types)
    and not exists (
      select 1 from public.workflow_tasks previous
      where previous.run_id = t.run_id
        and previous.position < t.position
        and previous.status <> 'completed'
    )
  order by t.available_at, t.created_at, t.position
  limit 1
  for update of t skip locked;

  if not found then return; end if;

  v_token := pg_catalog.gen_random_uuid();
  update public.workflow_tasks t
  set status = 'running',
      attempt_count = t.attempt_count + 1,
      worker_id = p_worker_id,
      lease_token = v_token,
      locked_until = pg_catalog.clock_timestamp() + make_interval(secs => p_lease_seconds),
      last_heartbeat_at = pg_catalog.clock_timestamp(),
      last_error = null
  where t.id = v_task.id
  returning t.* into v_task;

  update public.workflow_runs r
  set status = 'running'
  where r.id = v_task.run_id and r.status = 'queued';

  insert into public.workflow_events(run_id, owner_id, event_type, payload)
  values (v_task.run_id, v_task.owner_id, 'task.claimed',
    pg_catalog.jsonb_build_object('task_id', v_task.id, 'worker_id', p_worker_id,
      'attempt', v_task.attempt_count));

  return query select v_task.id, v_task.run_id, v_task.task_type, v_task.position,
    v_task.attempt_count, v_task.max_attempts, v_task.lease_token, v_task.payload;
end;
$$;

create or replace function public.fvdc_worker_heartbeat(
  p_task_id uuid, p_worker_id text, p_lease_token uuid, p_lease_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare v_updated integer;
begin
  if session_user <> 'postgres'
    and not pg_catalog.pg_has_role(session_user, 'fvdc_worker', 'member') then
    raise exception 'worker_role_required' using errcode = '42501';
  end if;
  if p_lease_seconds not between 15 and 3600 then
    raise exception 'invalid_lease_duration' using errcode = '22023';
  end if;

  update public.workflow_tasks
  set locked_until = pg_catalog.clock_timestamp() + make_interval(secs => p_lease_seconds),
      last_heartbeat_at = pg_catalog.clock_timestamp()
  where id = p_task_id and status = 'running'
    and worker_id = p_worker_id and lease_token = p_lease_token
    and locked_until > pg_catalog.clock_timestamp();
  get diagnostics v_updated = row_count;
  return v_updated = 1;
end;
$$;

create or replace function public.fvdc_worker_complete(
  p_task_id uuid, p_worker_id text, p_lease_token uuid, p_result jsonb default '{}'::jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_task public.workflow_tasks%rowtype;
  v_next_exists boolean;
  v_run_status text;
begin
  if session_user <> 'postgres'
    and not pg_catalog.pg_has_role(session_user, 'fvdc_worker', 'member') then
    raise exception 'worker_role_required' using errcode = '42501';
  end if;

  update public.workflow_tasks t
  set status = 'completed', result = coalesce(p_result, '{}'::jsonb),
      completed_at = pg_catalog.clock_timestamp(), locked_until = null,
      worker_id = null, lease_token = null, last_heartbeat_at = null
  where t.id = p_task_id and t.status = 'running'
    and t.worker_id = p_worker_id and t.lease_token = p_lease_token
    and t.locked_until > pg_catalog.clock_timestamp()
  returning t.* into v_task;

  if not found then return false; end if;

  if v_task.task_type in ('script', 'assembly') then
    v_run_status := 'waiting_approval';
  else
    select exists (
      select 1 from public.workflow_tasks t
      where t.run_id = v_task.run_id and t.position > v_task.position
        and t.status not in ('completed', 'cancelled')
    ) into v_next_exists;
    v_run_status := case when v_next_exists then 'running' else 'completed' end;
  end if;

  update public.workflow_runs set status = v_run_status where id = v_task.run_id;
  insert into public.workflow_events(run_id, owner_id, event_type, payload)
  values (v_task.run_id, v_task.owner_id, 'task.completed',
    pg_catalog.jsonb_build_object('task_id', v_task.id, 'worker_id', p_worker_id,
      'next_state', v_run_status));
  return true;
end;
$$;

create or replace function public.fvdc_worker_fail(
  p_task_id uuid, p_worker_id text, p_lease_token uuid,
  p_error text, p_retry_delay_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_task public.workflow_tasks%rowtype;
  v_next_status text;
begin
  if session_user <> 'postgres'
    and not pg_catalog.pg_has_role(session_user, 'fvdc_worker', 'member') then
    raise exception 'worker_role_required' using errcode = '42501';
  end if;
  if p_retry_delay_seconds not between 1 and 900 then
    raise exception 'invalid_retry_delay' using errcode = '22023';
  end if;

  select t.* into v_task from public.workflow_tasks t
  where t.id = p_task_id and t.status = 'running'
    and t.worker_id = p_worker_id and t.lease_token = p_lease_token
    and t.locked_until > pg_catalog.clock_timestamp()
  for update;
  if not found then return false; end if;

  v_next_status := case when v_task.attempt_count < v_task.max_attempts
    then 'retrying' else 'failed' end;
  update public.workflow_tasks
  set status = v_next_status,
      available_at = case when v_next_status = 'retrying'
        then pg_catalog.clock_timestamp() + make_interval(secs => p_retry_delay_seconds)
        else available_at end,
      last_error = left(coalesce(p_error, 'Task failed.'), 500),
      locked_until = null, worker_id = null, lease_token = null,
      last_heartbeat_at = null
  where id = p_task_id;

  update public.workflow_runs
  set status = case when v_next_status = 'failed' then 'failed' else 'queued' end
  where id = v_task.run_id;

  insert into public.workflow_events(run_id, owner_id, event_type, payload)
  values (v_task.run_id, v_task.owner_id, 'task.failed',
    pg_catalog.jsonb_build_object('task_id', v_task.id, 'worker_id', p_worker_id,
      'task_status', v_next_status, 'error', left(coalesce(p_error, 'Task failed.'), 500)));
  return true;
end;
$$;

create or replace function public.fvdc_worker_recover_expired(p_limit integer default 50)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_task record;
  v_task_status text;
  v_count integer := 0;
begin
  if session_user <> 'postgres'
    and not pg_catalog.pg_has_role(session_user, 'fvdc_worker', 'member') then
    raise exception 'worker_role_required' using errcode = '42501';
  end if;
  if p_limit not between 1 and 500 then
    raise exception 'invalid_recovery_limit' using errcode = '22023';
  end if;

  for v_task in
    select t.id, t.run_id, t.owner_id, t.attempt_count, t.max_attempts
    from public.workflow_tasks t
    where t.status = 'running' and t.locked_until <= pg_catalog.clock_timestamp()
    order by t.locked_until
    limit p_limit
    for update of t skip locked
  loop
    v_task_status := case when v_task.attempt_count < v_task.max_attempts
      then 'retrying' else 'failed' end;

    update public.workflow_tasks
    set status = v_task_status,
        available_at = case when v_task_status = 'retrying'
          then pg_catalog.clock_timestamp() else available_at end,
        last_error = 'Worker lease expired; task recovered.',
        locked_until = null, worker_id = null, lease_token = null,
        last_heartbeat_at = null
    where id = v_task.id;

    update public.workflow_runs r
    set status = case when exists (
      select 1 from public.workflow_tasks t
      where t.run_id = r.id and t.status = 'failed'
    ) then 'failed' else 'queued' end
    where r.id = v_task.run_id;

    insert into public.workflow_events(run_id, owner_id, event_type, payload)
    values (v_task.run_id, v_task.owner_id, 'task.lease_expired',
      pg_catalog.jsonb_build_object('task_id', v_task.id, 'task_status', v_task_status));
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

-- Only the dedicated worker role can execute lifecycle functions.
revoke all on function public.fvdc_worker_claim(text, text[], integer) from public, anon, authenticated;
revoke all on function public.fvdc_worker_heartbeat(uuid, text, uuid, integer) from public, anon, authenticated;
revoke all on function public.fvdc_worker_complete(uuid, text, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.fvdc_worker_fail(uuid, text, uuid, text, integer) from public, anon, authenticated;
revoke all on function public.fvdc_worker_recover_expired(integer) from public, anon, authenticated;

grant usage on schema public to fvdc_worker;
grant execute on function public.fvdc_worker_claim(text, text[], integer) to fvdc_worker;
grant execute on function public.fvdc_worker_heartbeat(uuid, text, uuid, integer) to fvdc_worker;
grant execute on function public.fvdc_worker_complete(uuid, text, uuid, jsonb) to fvdc_worker;
grant execute on function public.fvdc_worker_fail(uuid, text, uuid, text, integer) to fvdc_worker;
grant execute on function public.fvdc_worker_recover_expired(integer) to fvdc_worker;

-- An approval is a gate transition only; it never performs external publishing.
create or replace function public.fvdc_sync_run_after_approval()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.decision = 'approved' and new.approval_type = 'script' then
    update public.workflow_runs set status = 'queued' where id = new.run_id;
  elsif new.decision = 'approved' and new.approval_type = 'final_video' then
    update public.workflow_runs set status = 'completed' where id = new.run_id;
  elsif new.decision = 'rejected' and new.approval_type in ('script', 'final_video') then
    update public.workflow_runs set status = 'waiting_approval' where id = new.run_id;
  end if;
  return new;
end;
$$;

drop trigger if exists workflow_approval_sync_run on public.workflow_approvals;
create trigger workflow_approval_sync_run
after insert on public.workflow_approvals
for each row execute function public.fvdc_sync_run_after_approval();
