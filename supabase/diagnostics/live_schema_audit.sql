-- FVDC live schema and migration preflight inventory.
-- READ ONLY: SELECT statements only. This file does not apply migrations,
-- create/alter/drop objects, change data, or enable the Worker.
-- Run only in the dedicated FVDC Supabase project.

-- 1) Migration ledger: show the exact entries recorded in this database.
select
  to_regclass('supabase_migrations.schema_migrations') as migration_ledger_relation;

select version, name
from supabase_migrations.schema_migrations
order by version;

-- Compare the complete repository migration chain with the live ledger.
with expected(version, name) as (
  values
    ('20261227171841', 'profiles_and_projects'),
    ('20261227172822', 'workflow_orchestrator'),
    ('20261227172900', 'workflow_brief'),
    ('20261227173000', 'ai_usage_monitoring'),
    ('20261227173100', 'ai_usage_monitoring_concurrency'),
    ('20261227173200', 'script_generation_and_approval_gate'),
    ('20261227173300', 'script_revision_lifecycle'),
    ('20261227173400', 'restrict_approval_trigger_rpc'),
    ('20261227173500', 'restrict_script_trigger_rpcs')
)
select
  e.version,
  e.name,
  m.version is not null as recorded_in_live_ledger,
  case
    when m.version is null then 'NOT_RECORDED'
    when m.name is distinct from e.name then 'NAME_MISMATCH'
    else 'RECORDED'
  end as ledger_status
from expected e
left join supabase_migrations.schema_migrations m
  on m.version = e.version
order by e.version;

-- 2) Inventory required tables and their presence.
with expected(table_name) as (
  values
    ('profiles'),
    ('projects'),
    ('workflows'),
    ('workflow_runs'),
    ('workflow_tasks'),
    ('workflow_events'),
    ('workflow_approvals'),
    ('workflow_idempotency'),
    ('workflow_script_outputs'),
    ('ai_usage_records'),
    ('ai_usage_alerts')
)
select
  e.table_name,
  to_regclass(format('public.%I', e.table_name)) is not null as exists_in_public
from expected e
order by e.table_name;

-- 3) Inspect RLS status on all expected application tables.
select
  c.relname as table_name,
  c.relrowsecurity as rls_enabled,
  c.relforcerowsecurity as rls_forced
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind in ('r', 'p')
  and c.relname in (
    'profiles', 'projects', 'workflows', 'workflow_runs',
    'workflow_tasks', 'workflow_events', 'workflow_approvals',
    'workflow_idempotency', 'workflow_script_outputs',
    'ai_usage_records', 'ai_usage_alerts'
  )
order by c.relname;

-- 4) List ownership policies and their predicates.
select
  schemaname,
  tablename,
  policyname,
  permissive,
  roles,
  cmd,
  qual,
  with_check
from pg_policies
where schemaname = 'public'
  and tablename in (
    'profiles', 'projects', 'workflows', 'workflow_runs',
    'workflow_tasks', 'workflow_events', 'workflow_approvals',
    'workflow_idempotency', 'workflow_script_outputs',
    'ai_usage_records', 'ai_usage_alerts'
  )
order by tablename, policyname;

-- 5) Inspect important API/Worker functions, SECURITY DEFINER status,
-- search_path settings, and direct EXECUTE privileges.
select
  p.proname as function_name,
  pg_get_function_identity_arguments(p.oid) as identity_arguments,
  p.prosecdef as security_definer,
  p.proconfig as function_settings,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_can_execute,
  has_function_privilege('anon', p.oid, 'EXECUTE') as anon_can_execute,
  case
    when exists (select 1 from pg_roles where rolname = 'fvdc_worker')
      then has_function_privilege('fvdc_worker', p.oid, 'EXECUTE')
    else false
  end as worker_can_execute,
  has_function_privilege('postgres', p.oid, 'EXECUTE') as postgres_can_execute
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'fvdc_create_workflow_run',
    'fvdc_submit_workflow_approval',
    'fvdc_sync_run_after_approval',
    'fvdc_worker_claim',
    'fvdc_worker_complete',
    'fvdc_worker_heartbeat',
    'fvdc_worker_fail',
    'fvdc_worker_recover_expired',
    'fvdc_worker_record_ai_usage',
    'fvdc_worker_get_script_output',
    'fvdc_worker_save_script_output',
    'fvdc_request_script_revision',
    'fvdc_validate_script_approval_version',
    'fvdc_advance_workflow_after_approval'
  )
order by p.proname, identity_arguments;

-- 6) Inspect the relevant trigger definitions. The approval trigger must
-- remain installed after direct EXECUTE privileges are revoked from API roles.
select
  tbl.relname as table_name,
  trg.tgname as trigger_name,
  pg_get_triggerdef(trg.oid, true) as trigger_definition
from pg_trigger trg
join pg_class tbl on tbl.oid = trg.tgrelid
join pg_namespace n on n.oid = tbl.relnamespace
where n.nspname = 'public'
  and not trg.tgisinternal
  and tbl.relname in ('workflow_approvals', 'workflow_tasks', 'workflow_runs')
order by tbl.relname, trg.tgname;

-- 7) Check the dedicated Worker role without enabling it.
select
  rolname,
  rolcanlogin,
  rolinherit,
  rolsuper
from pg_roles
where rolname = 'fvdc_worker';

-- 8) Snapshot existing business-record counts. This is read-only and helps
-- confirm that a later approved migration did not reset existing data.
select 'projects' as table_name, count(*)::bigint as row_count
from public.projects
union all
select 'workflow_runs', count(*)::bigint from public.workflow_runs
union all
select 'workflow_tasks', count(*)::bigint from public.workflow_tasks
union all
select 'workflow_approvals', count(*)::bigint from public.workflow_approvals
order by table_name;
