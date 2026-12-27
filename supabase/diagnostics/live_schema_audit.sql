-- FVDC live schema inventory.
-- READ ONLY: this file contains SELECT statements only. It does not apply migrations,
-- create/alter/drop objects, change data, or enable the Worker.
-- Run in the SQL editor for the dedicated FVDC Supabase project only.

-- 1) Confirm that the migration ledger is available and inspect its recorded entries.
select
  to_regclass('supabase_migrations.schema_migrations') as migration_ledger_relation;

select version, name
from supabase_migrations.schema_migrations
order by version;

-- 2) Inventory the core and later-stage tables expected by the repository.
with expected(table_name) as (
  values
    ('profiles'),
    ('projects'),
    ('workflow_runs'),
    ('workflow_tasks'),
    ('workflow_approvals'),
    ('workflow_events'),
    ('workflow_script_outputs'),
    ('ai_usage_records'),
    ('ai_usage_alerts')
)
select
  e.table_name,
  to_regclass(format('public.%I', e.table_name)) is not null as exists_in_public
from expected e
order by e.table_name;

-- 3) Inspect Row Level Security status for existing workflow and AI tables.
select
  c.relname as table_name,
  c.relrowsecurity as rls_enabled,
  c.relforcerowsecurity as rls_forced
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind in ('r', 'p')
  and c.relname in (
    'profiles',
    'projects',
    'workflow_runs',
    'workflow_tasks',
    'workflow_approvals',
    'workflow_events',
    'workflow_script_outputs',
    'ai_usage_records',
    'ai_usage_alerts'
  )
order by c.relname;

-- 4) List policies on the relevant tables, including their commands and predicates.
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
    'profiles',
    'projects',
    'workflow_runs',
    'workflow_tasks',
    'workflow_approvals',
    'workflow_events',
    'workflow_script_outputs',
    'ai_usage_records',
    'ai_usage_alerts'
  )
order by tablename, policyname;

-- 5) Inventory important API/Worker functions by name and exact argument signature.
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
  end as worker_can_execute
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'fvdc_create_workflow_run',
    'fvdc_submit_workflow_approval',
    'fvdc_worker_claim',
    'fvdc_worker_complete',
    'fvdc_worker_heartbeat',
    'fvdc_worker_record_ai_usage',
    'fvdc_worker_get_script_output',
    'fvdc_worker_save_script_output',
    'fvdc_request_script_revision',
    'fvdc_validate_script_approval_version',
    'fvdc_advance_workflow_after_approval'
  )
order by p.proname, identity_arguments;

-- 6) Inspect triggers that control task and approval lifecycle transitions.
select
  tbl.relname as table_name,
  trg.tgname as trigger_name,
  pg_get_triggerdef(trg.oid, true) as trigger_definition
from pg_trigger trg
join pg_class tbl on tbl.oid = trg.tgrelid
join pg_namespace n on n.oid = tbl.relnamespace
where n.nspname = 'public'
  and not trg.tgisinternal
  and tbl.relname in ('workflow_approvals', 'workflow_tasks')
order by tbl.relname, trg.tgname;

-- 7) Check whether the dedicated Worker role exists and whether it can log in.
select
  rolname,
  rolcanlogin,
  rolinherit
from pg_roles
where rolname = 'fvdc_worker';
