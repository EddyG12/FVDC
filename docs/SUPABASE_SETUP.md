# FVDC — Supabase setup and migration reconciliation

## Project boundary

This runbook applies only to the dedicated FVDC Supabase project. Keep FVDC isolated from GEDDY: never reuse GEDDY's Supabase organization, project, database, storage, users, credentials, deployments, or secrets.

The live FVDC project is reachable and reports ACTIVE_HEALTHY. This status confirms project availability; it does not prove that its schema matches the latest repository migrations.

## Credential boundary

The API uses:

- SUPABASE_URL: the HTTPS URL of the dedicated FVDC project.
- SUPABASE_PUBLISHABLE_KEY: the publishable key for that project.

The API verifies the user's bearer token and forwards that user's token for Data API requests. PostgreSQL Row Level Security is the ownership boundary.

Never put a Supabase secret/service-role key, database password, or other privileged credential in Android, a browser client, source control, .env.example, issue comments, or logs. Keep provider credentials in an approved server-side secret manager only.

## Current live-state findings

The latest read-only inspection reported:

- The project is active and healthy.
- The migration ledger contains two baseline entries named profiles_and_projects and workflow_orchestrator.
- The repository's later migrations 20261227000400 through 20261227000800 are not recorded in the live migration ledger.
- The live database contains workflow tables and baseline workflow/worker functions.
- The live database does not currently contain workflow_script_outputs, ai_usage_records, or ai_usage_alerts.
- The live database does not currently expose fvdc_request_script_revision or fvdc_worker_record_ai_usage.

The migration ledger and schema must be reconciled with the actual SQL definitions before any migration is applied. Do not infer that a migration is safe to re-run merely because it uses IF NOT EXISTS: functions, triggers, policies, grants, and constraints can still differ.

## Migration dependency order in the repository

The relevant migration files are:

1. 20261227000100_profiles_and_projects.sql
2. 20261227000200_workflow_orchestrator.sql
3. 20261227000400_workflow_brief.sql
4. 20261227000500_ai_usage_monitoring.sql
5. 20261227000600_ai_usage_monitoring_concurrency.sql
6. 20261227000700_script_generation_and_approval_gate.sql
7. 20261227000800_script_revision_lifecycle.sql

The later dependencies are important:

- Migration 004 adds the brief-aware workflow creation overload and relies on the existing workflow schema and RPC.
- Migration 005 adds AI usage tables and the worker usage-recording function.
- Migration 006 hardens the usage-recording function introduced in 005.
- Migration 007 adds immutable script outputs and depends on the usage tables/function from 005/006.
- Migration 008 adds the script-revision lifecycle and depends on the script-output schema and approval gate from 007.

Do not apply 008 by itself. Do not run this chain against the live database until the baseline and drift have been reconciled and the exact plan has been separately approved.

## Safe reconciliation procedure

1. Confirm the Supabase project reference and environment before inspecting anything.
2. Run the read-only inventory in supabase/diagnostics/live_schema_audit.sql.
3. Compare the migration ledger, tables, functions, triggers, RLS policies, and grants with the repository SQL.
4. Reproduce the full migration chain in the disposable PostgreSQL CI service.
5. Investigate any pre-existing objects that differ from migration output; prepare forward-only corrective migrations where necessary.
6. Review the exact SQL diff and rollback/recovery approach.
7. Obtain separate explicit authorization before applying any named migration or corrective SQL to the live project.
8. After an approved application, repeat the read-only audit and run authenticated owner-isolation and workflow lifecycle checks.

## Operational safeguards

- Keep the Worker disabled until database compatibility, hosting, credentials, retries, and cost controls are verified.
- Do not make live AI provider calls during schema reconciliation.
- Do not delete, truncate, recreate, or reset existing user/project/workflow data.
- Preserve script versions and approval history.
- A successful disposable PostgreSQL CI run is not proof of live Supabase compatibility.
