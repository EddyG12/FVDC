-- Persist scene image metadata and protect private Storage objects.
-- Source-only until a separate production migration authorization is granted.
begin;

create table public.workflow_visual_outputs (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.workflow_tasks(id) on delete cascade,
  run_id uuid not null references public.workflow_runs(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  source_script_version text not null check (length(source_script_version) between 1 and 160),
  scene_number integer not null check (scene_number between 1 and 8),
  heading text not null check (length(heading) between 1 and 300),
  content_type text not null check (content_type = 'image/png'),
  file_name text not null check (length(file_name) between 1 and 100),
  storage_path text not null unique check (length(storage_path) between 1 and 500),
  file_size_bytes integer not null check (file_size_bytes between 24 and 5242880),
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  unique (task_id, scene_number)
);

create index workflow_visual_outputs_owner_run_scene_idx
  on public.workflow_visual_outputs(owner_id, run_id, scene_number);

alter table public.workflow_visual_outputs enable row level security;
alter table public.workflow_visual_outputs force row level security;

create policy workflow_visual_outputs_owner_read
  on public.workflow_visual_outputs for select to authenticated
  using (owner_id = (select auth.uid()));

create policy workflow_visual_outputs_worker_access
  on public.workflow_visual_outputs for all to fvdc_worker
  using (pg_catalog.pg_has_role(current_user, 'fvdc_worker', 'member'))
  with check (pg_catalog.pg_has_role(current_user, 'fvdc_worker', 'member'));

revoke all on public.workflow_visual_outputs from public, anon;
grant select on public.workflow_visual_outputs to authenticated, fvdc_worker;
grant usage on schema public to fvdc_worker;

create or replace function public.fvdc_worker_save_visual_output(
  p_task_id uuid,
  p_lease_token uuid,
  p_source_script_version text,
  p_scene_number integer,
  p_heading text,
  p_file_name text,
  p_storage_path text,
  p_file_size_bytes integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fvdc_visual$
declare
  v_task public.workflow_tasks%rowtype;
  v_approval public.workflow_approvals%rowtype;
  v_latest_version text;
  v_existing public.workflow_visual_outputs%rowtype;
  v_saved public.workflow_visual_outputs%rowtype;
begin
  if session_user <> 'postgres'
    and not pg_catalog.pg_has_role(session_user, 'fvdc_worker', 'member') then
    raise exception 'worker_role_required' using errcode = '42501';
  end if;

  if p_task_id is null or p_lease_token is null
    or p_source_script_version is null or length(p_source_script_version) not between 1 and 160
    or p_scene_number is null or p_scene_number not between 1 and 8
    or p_heading is null or length(p_heading) not between 1 and 300
    or p_file_name is distinct from ('fvdc-escena-' || p_scene_number::text || '.png')
    or p_storage_path is null or length(p_storage_path) not between 1 and 500
    or p_file_size_bytes is null or p_file_size_bytes not between 24 and 5242880 then
    raise exception 'invalid_visual_output' using errcode = '22023';
  end if;

  select * into v_task
  from public.workflow_tasks
  where id = p_task_id and task_type = 'visuals'
    and status = 'running' and lease_token = p_lease_token
    and locked_until > pg_catalog.clock_timestamp()
  for update;

  if not found then
    raise exception 'visual_task_lease_invalid' using errcode = '42501';
  end if;

  if p_storage_path is distinct from (
    v_task.run_id::text || '/' || v_task.id::text || '/scene-' || p_scene_number::text || '.png'
  ) then
    raise exception 'invalid_visual_storage_path' using errcode = '22023';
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

  select * into v_existing
  from public.workflow_visual_outputs
  where task_id = p_task_id and scene_number = p_scene_number;

  if found then
    if v_existing.source_script_version <> p_source_script_version
      or v_existing.storage_path <> p_storage_path then
      raise exception 'visual_output_script_version_mismatch' using errcode = '23514';
    end if;
    return pg_catalog.jsonb_build_object('id', v_existing.id);
  end if;

  insert into public.workflow_visual_outputs(
    task_id, run_id, owner_id, source_script_version, scene_number,
    heading, content_type, file_name, storage_path, file_size_bytes
  ) values (
    v_task.id, v_task.run_id, v_task.owner_id, p_source_script_version,
    p_scene_number, p_heading, 'image/png', p_file_name, p_storage_path, p_file_size_bytes
  )
  returning * into v_saved;

  return pg_catalog.jsonb_build_object('id', v_saved.id);
end;
$fvdc_visual$;

revoke all on function public.fvdc_worker_save_visual_output(uuid, uuid, text, integer, text, text, text, integer)
  from public, anon, authenticated;
grant execute on function public.fvdc_worker_save_visual_output(uuid, uuid, text, integer, text, text, text, integer)
  to fvdc_worker;

-- Supabase Storage is not present in disposable PostgreSQL CI. Configure its
-- private bucket and owner-scoped read policy only when the Storage schema exists.
do $fvdc_storage$
begin
  if pg_catalog.to_regclass('storage.buckets') is not null
    and pg_catalog.to_regclass('storage.objects') is not null then
    execute $sql$
      insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
      values ('fvdc-visuals', 'fvdc-visuals', false, 5242880, array['image/png'])
      on conflict (id) do update
      set public = false, file_size_limit = 5242880, allowed_mime_types = array['image/png']
    $sql$;
    execute 'drop policy if exists fvdc_visuals_owner_read on storage.objects';
    execute $sql$
      create policy fvdc_visuals_owner_read on storage.objects
      for select to authenticated
      using (
        bucket_id = 'fvdc-visuals'
        and exists (
          select 1 from public.workflow_visual_outputs v
          where v.storage_path = name and v.owner_id = (select auth.uid())
        )
      )
    $sql$;
  end if;
end;
$fvdc_storage$;

commit;
