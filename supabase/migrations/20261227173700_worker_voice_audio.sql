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
grant select, insert on public.workflow_voice_outputs to fvdc_worker;

commit;
