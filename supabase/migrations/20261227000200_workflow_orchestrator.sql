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
  if p_stages is null or cardinality(p_stages) = 0 or cardinality(p_stages) > 8 then
    raise exception 'invalid_workflow_stages' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_stages) s where s not in ('script', 'voice', 'visuals', 'assembly')) then
    raise exception 'unsupported_workflow_stage' using errcode = '22023';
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
  if not exists (select 1 from public.workflow_runs r where r.id = p_run_id
    and r.owner_id = v_owner and r.status = 'waiting_approval') then
    raise exception 'workflow_not_waiting_for_approval' using errcode = 'P0002';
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
