# FVDC — Supabase setup and migration reconciliation

## Project boundary

This runbook applies only to the dedicated FVDC Supabase project. Keep FVDC isolated from GEDDY: never reuse GEDDY's Supabase organization, project, database, storage, users, credentials, deployments, or secrets.

The live FVDC project has reported `ACTIVE_HEALTHY`. This confirms project availability; it does not prove that its schema matches the latest repository migrations.

## Credential boundary

The API uses:

- `SUPABASE_URL`: the HTTPS URL of the dedicated FVDC project.
- `SUPABASE_PUBLISHABLE_KEY`: the publishable key for that project.

The API verifies the user's bearer token and forwards that user's token for Data API requests. PostgreSQL Row Level Security is the ownership boundary.

Never put a Supabase secret/service-role key, database password, or other privileged credential in Android, a browser client, source control, `.env.example`, issue comments, or logs. Keep provider credentials in an approved server-side secret manager only.

## Current live-state snapshot

Read-only inspection on 2026-12-27 found:

- The project is active and healthy.
- The migration ledger contains exactly two entries: `20261227171841_profiles_and_projects` and `20261227172822_workflow_orchestrator`.
- The `main` baseline contains nine migration files. This feature branch adds `20261227173600_worker_approved_script_access.sql`, for ten files total if merged. The live ledger still contains only the two baseline entries; the eight later migrations from `20261227172900` through `20261227173600` are not recorded there.
- Existing public tables include profiles, projects, workflows, workflow_runs, workflow_tasks, workflow_events, workflow_approvals, and workflow_idempotency. Their RLS is enabled.
- The live database does not currently contain `workflow_script_outputs`, `ai_usage_records`, or `ai_usage_alerts`.
- The live database does not currently expose `fvdc_request_script_revision`, `fvdc_worker_record_ai_usage`, the script-output Worker RPCs, or the new branch-only `fvdc_worker_get_approved_script` RPC.
- The `fvdc_worker` role exists with login disabled. Do not enable login or create a database credential as part of migration reconciliation.
- The existing `workflow_approval_sync_run` trigger calls `fvdc_sync_run_after_approval()`. In this snapshot, direct EXECUTE is still available to `anon` and `authenticated`; migration `20261227173400` is intended to revoke those direct RPC permissions without removing the trigger.
- Existing data was present: 2 projects, 1 workflow run, 2 workflow tasks, and 0 approval records.

This is a point-in-time inventory, not a guarantee that the live state has not changed since the inspection. Re-run the read-only diagnostics immediately before any production operation.

The migration ledger and schema must be reconciled with the actual SQL definitions before any migration is applied. Do not infer that a migration is safe to re-run merely because it uses `IF NOT EXISTS`: functions, triggers, policies, grants, and constraints can still differ.

## Complete migration inventory and dependency order

The nine migration files on `main` plus the new feature-branch migration are:

1. `20261227171841_profiles_and_projects.sql` — identity and project foundation.
2. `20261227172822_workflow_orchestrator.sql` — workflow, run, task, event, approval, idempotency, and Worker lifecycle foundation.
3. `20261227172900_workflow_brief.sql` — adds a brief-aware overload of workflow creation while retaining the existing three-argument RPC.
4. `20261227173000_ai_usage_monitoring.sql` — adds AI usage and alert tables plus the Worker usage-recording RPC.
5. `20261227173100_ai_usage_monitoring_concurrency.sql` — hardens AI usage validation and serializes per-owner monthly threshold accounting.
6. `20261227173200_script_generation_and_approval_gate.sql` — adds immutable script outputs, Worker script-output RPCs, and script approval validation.
7. `20261227173300_script_revision_lifecycle.sql` — adds version-aware approvals and the script revision lifecycle.
8. `20261227173400_restrict_approval_trigger_rpc.sql` — revokes direct API-role EXECUTE privileges on the trigger-only `fvdc_sync_run_after_approval()` function.
9. `20261227173500_restrict_script_trigger_rpcs.sql` — revokes direct API-role EXECUTE privileges on the script approval trigger functions.
10. `20261227173600_worker_approved_script_access.sql` — lets the dedicated Worker read only the latest script version with an explicit, current human approval; it grants no access to `anon` or `authenticated`.

Dependencies and safety notes:

- Migration 3 depends on the workflow schema and the existing three-argument workflow creation function from migration 2.
- Migration 4 depends on the workflow task/run schema and the `fvdc_worker` role created by migration 2.
- Migration 5 replaces the usage-recording function introduced by migration 4; it is forward-only and should not be substituted with the older definition.
- Migration 6 depends on the usage tables and function from migrations 4 and 5.
- Migration 7 depends on the script output table and approval gate introduced by migration 6.
- Migrations 8 and 9 depend on trigger functions created by earlier migrations. Revoking direct EXECUTE does not remove or disable an already-installed trigger.
- Migration 10 depends on the script output and approval tables from migrations 6 and 7; it must run after all prior migrations.
- Apply only a fully reconciled chain in timestamp order. Do not apply a later migration by itself or mark a migration as applied without verifying that its exact effects are already present.

## Safe reconciliation procedure

1. Confirm the Supabase project reference and environment before inspecting anything.
2. Run the read-only inventory in `supabase/diagnostics/live_schema_audit.sql`.
3. Compare the migration ledger, tables, columns, constraints, indexes, functions, triggers, RLS policies, and grants with the repository SQL.
4. Reproduce all ten migrations in the disposable PostgreSQL CI service after the feature branch is merged or checked out.
5. Investigate pre-existing objects that differ from migration output; prepare forward-only corrective migrations only where necessary.
6. Review the exact SQL diff, lock/transaction implications, and recovery approach.
7. Obtain separate explicit authorization before applying any named migration or corrective SQL to the live project.
8. After an approved application, repeat the read-only audit and run authenticated owner-isolation and workflow lifecycle checks.

## Operational safeguards

- Keep the Worker disabled until database compatibility, hosting, credentials, retries, and cost controls are verified.
- Do not make live AI provider calls during schema reconciliation.
- Do not delete, truncate, recreate, or reset existing user/project/workflow data.
- Preserve script versions and approval history.
- A successful disposable PostgreSQL CI run is not proof of live Supabase compatibility.
- Keep Edge Function deployment, Worker activation, provider configuration, and production migrations as separately authorized operations.
