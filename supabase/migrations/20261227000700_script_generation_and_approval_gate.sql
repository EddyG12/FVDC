-- Persist immutable script versions, expose owner-scoped reads, and advance only after explicit human decisions.
create table if not exists public.workflow_script_outputs (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.workflow_tasks(id) on delete cascade,
  run_id uuid not null references public.workflow_runs(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  content text not null check (char_length(content) between 50 and 30000),
  content_version text not null check (char_length(content_version) between 1 and 160),
  provider text not null check (provider in ('openai', 'gemini')),
  model text not null check (char_length(model) between 1 and 160),
  input_tokens bigint not null check (input_tokens >= 0),
  output_tokens bigint not null check (output_tokens >= 0),
  estimated_cost_usd numeric(18, 8) not null check (estimated_cost_usd >= 0),
  created_at timestamptz not null default now(),
  unique (task_id, content_version)
);

create index if not exists workflow_script_outputs_run_created_idx
  on public.workflow_script_outputs(run_id, created_at desc);

alter table public.workflow_script_outputs enable row level security;
create policy workflow_script_outputs_owner_select on public.workflow_script_outputs
  for select to authenticated using ((select auth.uid()) = owner_id);
grant select on public.workflow_script_outputs to authenticated;

create or replace function public.fvdc_worker_get_script_output(p_task_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_output public.workflow_script_outputs%rowtype;
begin
  if session_user <> 'postgres'
    and not pg_catalog.pg_has_role(session_user, 'fvdc_worker', 'member') then
    raise exception 'worker_role_required' using errcode = '42501';
  end if;
  select * into v_output from public.workflow_script_outputs
  where task_id = p_task_id order by created_at desc limit 1;
  if not found then return null; end if;
  return to_jsonb(v_output);
end;
$$;

create or replace function public.fvdc_worker_save_script_output(
  p_task_id uuid,
  p_lease_token uuid,
  p_content text,
  p_content_version text,
  p_provider text,
  p_model text,
  p_input_tokens bigint,
  p_output_tokens bigint,
  p_estimated_cost_usd numeric,
  p_alert_thresholds_usd numeric[]
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_task public.workflow_tasks%rowtype;
  v_output public.workflow_script_outputs%rowtype;
  v_inserted integer := 0;
begin
  if session_user <> 'postgres'
    and not pg_catalog.pg_has_role(session_user, 'fvdc_worker', 'member') then
    raise exception 'worker_role_required' using errcode = '42501';
  end if;
  if p_task_id is null or p_lease_token is null
    or p_content is null or char_length(trim(p_content)) not between 50 and 30000
    or p_content_version is null or char_length(p_content_version) not between 1 and 160
    or p_provider is null or p_provider not in ('openai', 'gemini')
    or p_model is null or char_length(p_model) not between 1 and 160
    or p_input_tokens is null or p_input_tokens < 0
    or p_output_tokens is null or p_output_tokens < 0
    or p_estimated_cost_usd is null or p_estimated_cost_usd < 0 then
    raise exception 'invalid_script_output' using errcode = '22023';
  end if;

  select * into v_task from public.workflow_tasks
  where id = p_task_id and task_type = 'script' and status = 'running'
    and lease_token = p_lease_token and locked_until > pg_catalog.clock_timestamp()
  for update;
  if not found then raise exception 'worker_lease_invalid' using errcode = '42501'; end if;

  insert into public.workflow_script_outputs(
    task_id, run_id, owner_id, content, content_version, provider, model,
    input_tokens, output_tokens, estimated_cost_usd
  ) values (
    v_task.id, v_task.run_id, v_task.owner_id, trim(p_content), p_content_version,
    p_provider, p_model, p_input_tokens, p_output_tokens, p_estimated_cost_usd
  ) on conflict (task_id, content_version) do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted = 1 then
    perform public.fvdc_worker_record_ai_usage(
      v_task.id, 'script-generation-' || p_content_version, p_provider, p_model,
      'script_generation', p_input_tokens, p_output_tokens, p_estimated_cost_usd,
      p_alert_thresholds_usd
    );
  end if;

  select * into v_output from public.workflow_script_outputs
  where task_id = v_task.id and content_version = p_content_version;
  return to_jsonb(v_output);
end;
$$;

revoke all on function public.fvdc_worker_get_script_output(uuid) from public, anon, authenticated;
grant execute on function public.fvdc_worker_get_script_output(uuid) to fvdc_worker;
revoke all on function public.fvdc_worker_save_script_output(uuid, uuid, text, text, text, text, bigint, bigint, numeric, numeric[]) from public, anon, authenticated;
grant execute on function public.fvdc_worker_save_script_output(uuid, uuid, text, text, text, text, bigint, bigint, numeric, numeric[]) to fvdc_worker;

create or replace function public.fvdc_validate_script_approval_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.approval_type = 'script' and not exists (
    select 1 from public.workflow_script_outputs o
    where o.run_id = new.run_id and o.owner_id = new.owner_id
      and o.content_version = new.content_version
  ) then
    raise exception 'script_version_not_found' using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists workflow_script_approval_version on public.workflow_approvals;
create trigger workflow_script_approval_version
  before insert on public.workflow_approvals
  for each row execute function public.fvdc_validate_script_approval_version();

create or replace function public.fvdc_advance_workflow_after_approval()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_remaining boolean;
begin
  if new.approval_type not in ('script', 'final_video') then return new; end if;
  if new.decision = 'rejected' then
    update public.workflow_runs set status = 'failed' where id = new.run_id and owner_id = new.owner_id;
    update public.workflow_tasks
      set status = 'cancelled', locked_until = null, worker_id = null, lease_token = null
      where run_id = new.run_id and status in ('pending', 'retrying');
    insert into public.workflow_events(run_id, owner_id, event_type, payload)
      values (new.run_id, new.owner_id, 'workflow.approval_rejected',
        pg_catalog.jsonb_build_object('approval_type', new.approval_type, 'content_version', new.content_version));
  elsif new.decision = 'approved' then
    select exists (
      select 1 from public.workflow_tasks
      where run_id = new.run_id and status in ('pending', 'retrying', 'running')
    ) into v_remaining;
    update public.workflow_runs
      set status = case when v_remaining then 'queued' else 'completed' end
      where id = new.run_id and owner_id = new.owner_id;
    insert into public.workflow_events(run_id, owner_id, event_type, payload)
      values (new.run_id, new.owner_id, 'workflow.approval_accepted',
        pg_catalog.jsonb_build_object('approval_type', new.approval_type, 'content_version', new.content_version));
  end if;
  return new;
end;
$$;

drop trigger if exists workflow_approval_advances_run on public.workflow_approvals;
create trigger workflow_approval_advances_run
  after insert on public.workflow_approvals
  for each row execute function public.fvdc_advance_workflow_after_approval();
