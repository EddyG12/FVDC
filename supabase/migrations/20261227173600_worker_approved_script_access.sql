-- Expose only the exact latest approved script to the dedicated worker.
-- This is source-only until a separate production migration approval is granted.
begin;

create or replace function public.fvdc_worker_get_approved_script(p_run_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_approval public.workflow_approvals%rowtype;
  v_output public.workflow_script_outputs%rowtype;
  v_latest_version text;
begin
  if session_user <> 'postgres'
    and not pg_catalog.pg_has_role(session_user, 'fvdc_worker', 'member') then
    raise exception 'worker_role_required' using errcode = '42501';
  end if;

  if p_run_id is null then
    raise exception 'workflow_run_id_required' using errcode = '22023';
  end if;

  select * into v_approval
  from public.workflow_approvals
  where run_id = p_run_id and approval_type = 'script'
  order by decided_at desc, id desc
  limit 1;

  if not found or v_approval.decision <> 'approved' then
    raise exception 'latest_script_version_not_approved' using errcode = '42501';
  end if;

  select * into v_output
  from public.workflow_script_outputs
  where run_id = p_run_id
    and owner_id = v_approval.owner_id
    and content_version = v_approval.content_version
  order by created_at desc, id desc
  limit 1;

  if not found then
    raise exception 'approved_script_output_not_found' using errcode = 'P0002';
  end if;

  select content_version into v_latest_version
  from public.workflow_script_outputs
  where run_id = p_run_id and owner_id = v_approval.owner_id
  order by created_at desc, id desc
  limit 1;

  if v_latest_version is distinct from v_approval.content_version then
    raise exception 'approved_script_is_not_latest' using errcode = '42501';
  end if;

  return pg_catalog.jsonb_build_object(
    'run_id', v_output.run_id,
    'content', v_output.content,
    'content_version', v_output.content_version
  );
end;
$$;

revoke all on function public.fvdc_worker_get_approved_script(uuid)
  from public, anon, authenticated;
grant execute on function public.fvdc_worker_get_approved_script(uuid)
  to fvdc_worker;

commit;
