-- Persist real WAV narration generated locally by the Worker.
-- Source-only until a separate production migration authorization is granted.
begin;

create table public.workflow_voice_outputs (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null unique references public.workflow_tasks(id) on delete cascade,
  run_id uuid not null references public.workflow_runs(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  source_script_version text not null check (length(source_script_version) between 1 and 160),
  content_type text not null check (content_type = 'audio/wav'),
  file_name text not null check (file_name = 'fvdc-narracion.wav'),
  duration_seconds integer not null check (duration_seconds between 1 and 3600),
  audio_bytes bytea not null check (octet_length(audio_bytes) between 44 and 8388608),
  created_at timestamptz not null default pg_catalog.clock_timestamp()
);

create index workflow_voice_outputs_owner_run_created_idx
  on public.workflow_voice_outputs(owner_id, run_id, created_at desc);

alter table public.workflow_voice_outputs enable row level security;
alter table public.workflow_voice_outputs force row level security;

create policy workflow_voice_outputs_owner_read
  on public.workflow_voice_outputs for select to authenticated
  using (owner_id = (select auth.uid()));

create policy workflow_voice_outputs_worker_access
  on public.workflow_voice_outputs for all to fvdc_worker
  using (pg_catalog.pg_has_role(current_user, 'fvdc_worker', 'member'))
  with check (pg_catalog.pg_has_role(current_user, 'fvdc_worker', 'member'));

revoke all on public.workflow_voice_outputs from public, anon;
grant select on public.workflow_voice_outputs to authenticated;
grant select on public.workflow_voice_outputs to fvdc_worker;


create or replace function public.fvdc_worker_save_voice_output(
  p_task_id uuid,
  p_lease_token uuid,
  p_source_script_version text,
  p_file_name text,
  p_duration_seconds integer,
  p_audio_bytes bytea
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fvdc_voice$
declare
  v_task public.workflow_tasks%rowtype;
  v_approval public.workflow_approvals%rowtype;
  v_latest_version text;
  v_existing public.workflow_voice_outputs%rowtype;
  v_saved public.workflow_voice_outputs%rowtype;
begin
  if session_user <> 'postgres'
    and not pg_catalog.pg_has_role(session_user, 'fvdc_worker', 'member') then
    raise exception 'worker_role_required' using errcode = '42501';
  end if;

  if p_task_id is null or p_lease_token is null
    or p_source_script_version is null or length(p_source_script_version) not between 1 and 160
    or p_file_name is distinct from 'fvdc-narracion.wav'
    or p_duration_seconds is null or p_duration_seconds not between 1 and 3600
    or p_audio_bytes is null or pg_catalog.octet_length(p_audio_bytes) not between 44 and 8388608 then
    raise exception 'invalid_voice_output' using errcode = '22023';
  end if;

  select * into v_existing
  from public.workflow_voice_outputs
  where task_id = p_task_id;

  if found then
    if v_existing.source_script_version <> p_source_script_version then
      raise exception 'voice_output_script_version_mismatch' using errcode = '23514';
    end if;
    return pg_catalog.jsonb_build_object(
      'id', v_existing.id,
      'source_script_version', v_existing.source_script_version,
      'content_type', v_existing.content_type,
      'file_name', v_existing.file_name,
      'duration_seconds', v_existing.duration_seconds
    );
  end if;

  select * into v_task
  from public.workflow_tasks
  where id = p_task_id and task_type = 'voice'
    and status = 'running' and lease_token = p_lease_token
  for update;

  if not found then
    raise exception 'voice_task_lease_invalid' using errcode = '42501';
  end if;

  select * into v_approval
  from public.workflow_approvals
  where run_id = v_task.run_id and owner_id = v_task.owner_id
    and approval_type = 'script'
  order by decided_at desc, id desc
  limit 1;

  if not found or v_approval.decision <> 'approved'
    or v_approval.content_version <> p_source_script_version then
    raise exception 'latest_script_version_not_approved' using errcode = '42501';
  end if;

  select content_version into v_latest_version
  from public.workflow_script_outputs
  where run_id = v_task.run_id and owner_id = v_task.owner_id
  order by created_at desc, id desc
  limit 1;

  if v_latest_version is distinct from p_source_script_version then
    raise exception 'approved_script_is_not_latest' using errcode = '42501';
  end if;

  insert into public.workflow_voice_outputs(
    task_id, run_id, owner_id, source_script_version,
    content_type, file_name, duration_seconds, audio_bytes
  ) values (
    v_task.id, v_task.run_id, v_task.owner_id, p_source_script_version,
    'audio/wav', p_file_name, p_duration_seconds, p_audio_bytes
  )
  returning * into v_saved;

  return pg_catalog.jsonb_build_object(
    'id', v_saved.id,
    'source_script_version', v_saved.source_script_version,
    'content_type', v_saved.content_type,
    'file_name', v_saved.file_name,
    'duration_seconds', v_saved.duration_seconds
  );
end;
$fvdc_voice$;

revoke all on function public.fvdc_worker_save_voice_output(uuid, uuid, text, text, integer, bytea)
  from public, anon, authenticated;
grant execute on function public.fvdc_worker_save_voice_output(uuid, uuid, text, text, integer, bytea)
  to fvdc_worker;

commit;
