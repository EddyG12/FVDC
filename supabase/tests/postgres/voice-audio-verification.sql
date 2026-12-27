begin;

do $$
declare
  v_rls boolean;
  v_forced boolean;
begin
  select c.relrowsecurity, c.relforcerowsecurity
  into v_rls, v_forced
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname = 'workflow_voice_outputs';

  if v_rls is distinct from true or v_forced is distinct from true then
    raise exception 'voice output table must enforce row-level security';
  end if;

  if not has_table_privilege('authenticated', 'public.workflow_voice_outputs', 'select') then
    raise exception 'authenticated users must be able to read their own voice output';
  end if;
  if has_table_privilege('anon', 'public.workflow_voice_outputs', 'select') then
    raise exception 'anonymous users must not read voice outputs';
  end if;
  if has_table_privilege('fvdc_worker', 'public.workflow_voice_outputs', 'insert') then
    raise exception 'worker must not write voice outputs outside the lease-checked RPC';
  end if;
  if not has_function_privilege('fvdc_worker', 'public.fvdc_worker_save_voice_output(uuid, uuid, text, text, integer, bytea)', 'execute') then
    raise exception 'dedicated worker role must execute the lease-checked voice output RPC';
  end if;

  if not exists (
    select 1 from pg_catalog.pg_policies
    where schemaname = 'public' and tablename = 'workflow_voice_outputs'
      and policyname = 'workflow_voice_outputs_owner_read'
      and roles @> array['authenticated']::name[]
  ) then
    raise exception 'owner-scoped read policy is missing';
  end if;
  if not exists (
    select 1 from pg_catalog.pg_policies
    where schemaname = 'public' and tablename = 'workflow_voice_outputs'
      and policyname = 'workflow_voice_outputs_worker_access'
      and roles @> array['fvdc_worker']::name[]
  ) then
    raise exception 'worker-only write policy is missing';
  end if;
end;
$$;

rollback;
