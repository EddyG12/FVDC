-- Private MP4 outputs for the approved audiovisual assembly stage.
-- Source-only: do not apply to a live Supabase project without separate authorization.
begin;

create table public.workflow_video_outputs (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null unique references public.workflow_tasks(id) on delete cascade,
  run_id uuid not null references public.workflow_runs(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  source_script_version text not null check (length(source_script_version) between 1 and 160),
  content_version text not null unique check (length(content_version) = 64),
  content_type text not null check (content_type = 'video/mp4'),
  file_name text not null check (file_name = 'fvdc-video-final.mp4'),
  storage_path text not null unique check (length(storage_path) between 1 and 500),
  file_size_bytes integer not null check (file_size_bytes between 1024 and 104857600),
  duration_seconds numeric(10,3) not null check (duration_seconds > 0 and duration_seconds <= 900),
  created_at timestamptz not null default pg_catalog.clock_timestamp()
);

create index workflow_video_outputs_owner_run_idx
  on public.workflow_video_outputs(owner_id, run_id, created_at desc);

alter table public.workflow_video_outputs enable row level security;
alter table public.workflow_video_outputs force row level security;

create policy workflow_video_outputs_owner_read
  on public.workflow_video_outputs for select to authenticated
  using (owner_id = (select auth.uid()));

create policy workflow_video_outputs_worker_access
  on public.workflow_video_outputs for all to fvdc_worker
  using (pg_catalog.pg_has_role(current_user, 'fvdc_worker', 'member'))
  with check (pg_catalog.pg_has_role(current_user, 'fvdc_worker', 'member'));

revoke all on public.workflow_video_outputs from public, anon;
grant select on public.workflow_video_outputs to authenticated, fvdc_worker;
grant usage on schema public to fvdc_worker;

create or replace function public.fvdc_worker_save_video_output(
  p_task_id uuid,
  p_lease_token uuid,
  p_source_script_version text,
  p_storage_path text,
  p_file_name text,
  p_file_size_bytes integer,
  p_duration_seconds numeric,
  p_content_sha256 text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fvdc_video$
declare
  v_task public.workflow_tasks%rowtype;
  v_approval public.workflow_approvals%rowtype;
  v_latest_version text;
  v_voice_version text;
  v_visual_count integer;
  v_saved public.workflow_video_outputs%rowtype;
  v_content_version text;
begin
  if session_user <> 'postgres'
    and not pg_catalog.pg_has_role(session_user, 'fvdc_worker', 'member') then
    raise exception 'worker_role_required' using errcode = '42501';
  end if;

  if p_task_id is null or p_lease_token is null
    or p_source_script_version is null or length(p_source_script_version) not between 1 and 160
    or p_file_name is distinct from 'fvdc-video-final.mp4'
    or p_storage_path is null or length(p_storage_path) not between 1 and 500
    or p_file_size_bytes is null or p_file_size_bytes not between 1024 and 104857600
    or p_duration_seconds is null or p_duration_seconds <= 0 or p_duration_seconds > 900
    or p_content_sha256 is null or p_content_sha256 !~ '^[0-9a-f]{64}
    raise exception 'invalid_video_output' using errcode = '22023';
  end if;

  select * into v_task
  from public.workflow_tasks
  where id = p_task_id and task_type = 'assembly'
    and status = 'running' and lease_token = p_lease_token
    and locked_until > pg_catalog.clock_timestamp()
  for update;

  if not found then raise exception 'assembly_task_lease_invalid' using errcode = '42501'; end if;

  if p_storage_path is distinct from (v_task.run_id::text || '/' || v_task.id::text || '/final.mp4') then
    raise exception 'invalid_video_storage_path' using errcode = '22023';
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
  order by created_at desc, id desc limit 1;

  if v_latest_version is distinct from p_source_script_version then
    raise exception 'approved_script_is_not_latest' using errcode = '42501';
  end if;

  select source_script_version into v_voice_version
  from public.workflow_voice_outputs
  where run_id = v_task.run_id and owner_id = v_task.owner_id
  order by created_at desc, id desc limit 1;

  select count(*) into v_visual_count
  from public.workflow_visual_outputs
  where run_id = v_task.run_id and owner_id = v_task.owner_id
    and source_script_version = p_source_script_version;

  if v_voice_version is distinct from p_source_script_version or v_visual_count < 1 then
    raise exception 'assembly_assets_do_not_match_approved_script' using errcode = '23514';
  end if;

  v_content_version := pg_catalog.lower(p_content_sha256);

  select * into v_saved from public.workflow_video_outputs where task_id = p_task_id;
  if found then
    if v_saved.source_script_version <> p_source_script_version
      or v_saved.storage_path <> p_storage_path
      or v_saved.file_size_bytes <> p_file_size_bytes
      or v_saved.content_version <> p_content_sha256 then
      raise exception 'video_output_version_conflict' using errcode = '23514';
    end if;
    return pg_catalog.jsonb_build_object('id', v_saved.id, 'content_version', v_saved.content_version);
  end if;

  insert into public.workflow_video_outputs(
    task_id, run_id, owner_id, source_script_version, content_version,
    content_type, file_name, storage_path, file_size_bytes, duration_seconds
  ) values (
    v_task.id, v_task.run_id, v_task.owner_id, p_source_script_version, v_content_version,
    'video/mp4', p_file_name, p_storage_path, p_file_size_bytes, p_duration_seconds
  ) returning * into v_saved;

  return pg_catalog.jsonb_build_object('id', v_saved.id, 'content_version', v_saved.content_version);
end;
$fvdc_video$;

revoke all on function public.fvdc_worker_save_video_output(uuid, uuid, text, text, text, integer, numeric, text)
  from public, anon, authenticated;
grant execute on function public.fvdc_worker_save_video_output(uuid, uuid, text, text, text, integer, numeric)
  to fvdc_worker;

do $fvdc_video_storage$
begin
  if pg_catalog.to_regclass('storage.buckets') is not null
    and pg_catalog.to_regclass('storage.objects') is not null then
    execute $sql$
      insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
      values ('fvdc-videos', 'fvdc-videos', false, 104857600, array['video/mp4'])
      on conflict (id) do update
      set public = false, file_size_limit = 104857600, allowed_mime_types = array['video/mp4']
    $sql$;
    execute 'drop policy if exists fvdc_videos_owner_read on storage.objects';
    execute $sql$
      create policy fvdc_videos_owner_read on storage.objects
      for select to authenticated
      using (
        bucket_id = 'fvdc-videos'
        and exists (
          select 1 from public.workflow_video_outputs v
          where v.storage_path = name and v.owner_id = (select auth.uid())
        )
      )
    $sql$;
  end if;
end;
$fvdc_video_storage$;

commit;
 then
    raise exception 'invalid_video_output' using errcode = '22023';
  end if;

  select * into v_task
  from public.workflow_tasks
  where id = p_task_id and task_type = 'assembly'
    and status = 'running' and lease_token = p_lease_token
    and locked_until > pg_catalog.clock_timestamp()
  for update;

  if not found then raise exception 'assembly_task_lease_invalid' using errcode = '42501'; end if;

  if p_storage_path is distinct from (v_task.run_id::text || '/' || v_task.id::text || '/final.mp4') then
    raise exception 'invalid_video_storage_path' using errcode = '22023';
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
  order by created_at desc, id desc limit 1;

  if v_latest_version is distinct from p_source_script_version then
    raise exception 'approved_script_is_not_latest' using errcode = '42501';
  end if;

  select source_script_version into v_voice_version
  from public.workflow_voice_outputs
  where run_id = v_task.run_id and owner_id = v_task.owner_id
  order by created_at desc, id desc limit 1;

  select count(*) into v_visual_count
  from public.workflow_visual_outputs
  where run_id = v_task.run_id and owner_id = v_task.owner_id
    and source_script_version = p_source_script_version;

  if v_voice_version is distinct from p_source_script_version or v_visual_count < 1 then
    raise exception 'assembly_assets_do_not_match_approved_script' using errcode = '23514';
  end if;

  v_content_version := pg_catalog.md5(v_task.run_id::text || ':' || v_task.id::text || ':' || p_source_script_version || ':' ||
    p_storage_path || ':' || p_file_size_bytes::text || ':' || p_duration_seconds::text)
    || pg_catalog.md5(p_storage_path || ':' || p_source_script_version || ':' || p_file_size_bytes::text);

  select * into v_saved from public.workflow_video_outputs where task_id = p_task_id;
  if found then
    if v_saved.source_script_version <> p_source_script_version
      or v_saved.storage_path <> p_storage_path
      or v_saved.file_size_bytes <> p_file_size_bytes then
      raise exception 'video_output_version_conflict' using errcode = '23514';
    end if;
    return pg_catalog.jsonb_build_object('id', v_saved.id, 'content_version', v_saved.content_version);
  end if;

  insert into public.workflow_video_outputs(
    task_id, run_id, owner_id, source_script_version, content_version,
    content_type, file_name, storage_path, file_size_bytes, duration_seconds
  ) values (
    v_task.id, v_task.run_id, v_task.owner_id, p_source_script_version, v_content_version,
    'video/mp4', p_file_name, p_storage_path, p_file_size_bytes, p_duration_seconds
  ) returning * into v_saved;

  return pg_catalog.jsonb_build_object('id', v_saved.id, 'content_version', v_saved.content_version);
end;
$fvdc_video$;

revoke all on function public.fvdc_worker_save_video_output(uuid, uuid, text, text, text, integer, numeric)
  from public, anon, authenticated;
grant execute on function public.fvdc_worker_save_video_output(uuid, uuid, text, text, text, integer, numeric)
  to fvdc_worker;

do $fvdc_video_storage$
begin
  if pg_catalog.to_regclass('storage.buckets') is not null
    and pg_catalog.to_regclass('storage.objects') is not null then
    execute $sql$
      insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
      values ('fvdc-videos', 'fvdc-videos', false, 104857600, array['video/mp4'])
      on conflict (id) do update
      set public = false, file_size_limit = 104857600, allowed_mime_types = array['video/mp4']
    $sql$;
    execute 'drop policy if exists fvdc_videos_owner_read on storage.objects';
    execute $sql$
      create policy fvdc_videos_owner_read on storage.objects
      for select to authenticated
      using (
        bucket_id = 'fvdc-videos'
        and exists (
          select 1 from public.workflow_video_outputs v
          where v.storage_path = name and v.owner_id = (select auth.uid())
        )
      )
    $sql$;
  end if;
end;
$fvdc_video_storage$;

commit;
