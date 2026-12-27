-- Require the complete canonical production pipeline for all new runs.
-- Existing runs and task records are intentionally untouched.

create or replace function public.fvdc_create_workflow_run(
  p_project_id uuid,
  p_idempotency_key text,
  p_stages text[],
  p_brief text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run jsonb;
  v_run_id uuid;
  v_owner uuid := auth.uid();
  v_effective_key text;
begin
  if v_owner is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;
  if p_brief is null or char_length(trim(p_brief)) not between 10 and 5000 then
    raise exception 'invalid_workflow_brief' using errcode = '22023';
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 160 then
    raise exception 'invalid_idempotency_key' using errcode = '22023';
  end if;
  if p_stages is distinct from array['script', 'voice', 'visuals', 'assembly']::text[] then
    raise exception 'workflow_requires_complete_canonical_pipeline' using errcode = '22023';
  end if;

  v_effective_key := md5(p_idempotency_key || ':' || trim(p_brief));
  v_run := public.fvdc_create_workflow_run(p_project_id, v_effective_key, p_stages);
  v_run_id := (v_run ->> 'id')::uuid;

  update public.workflow_tasks
  set payload = jsonb_build_object('brief', trim(p_brief))
  where run_id = v_run_id
    and owner_id = v_owner
    and task_type = 'script'
    and position = 1
    and status = 'pending'
    and payload = '{}'::jsonb;

  return v_run;
end;
$$;

-- The legacy three-argument function remains available to trusted database
-- execution and existing fixtures, but clients must use the canonical wrapper.
revoke all on function public.fvdc_create_workflow_run(uuid, text, text[]) from public, anon, authenticated;
revoke all on function public.fvdc_create_workflow_run(uuid, text, text[], text) from public, anon;
grant execute on function public.fvdc_create_workflow_run(uuid, text, text[], text) to authenticated;
