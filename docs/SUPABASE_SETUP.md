# FVDC — Supabase setup runbook

## Purpose and scope

This runbook describes the dedicated Supabase project for FVDC. FVDC must remain isolated from GEDDY: do not reuse its Supabase organization, project, database, storage, credentials, users, or deployment environment.

The dedicated FVDC test project has been created. GitHub Actions secrets `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` have been configured. These setup steps do not prove that the API is connected to a live database.

## Credentials and application boundary

The current FVDC API expects:

- `SUPABASE_URL`: the HTTPS URL of the dedicated FVDC project.
- `SUPABASE_PUBLISHABLE_KEY`: the public publishable key for that same project.

The API verifies each user's bearer token with Supabase Auth and forwards that user's token to the Data API. PostgreSQL Row Level Security remains the ownership boundary.

Never add a Supabase secret key, service-role key, database password, or another privileged secret to the web client, Android app, `.env.example`, source control, issue tracker, or logs. Never reuse GEDDY credentials.

## Migration gate — separate approval required

The existing migrations are:

- `supabase/migrations/20261227000100_profiles_and_projects.sql`
- `supabase/migrations/20261227000200_workflow_orchestrator.sql`
- `supabase/migrations/20261227000400_workflow_brief.sql`

Neither migration is considered applied until its execution is explicitly authorized and verified in the dedicated FVDC test project.

Before applying either migration:

1. Verify the Supabase dashboard and project reference belong to FVDC.
2. Review the complete SQL diff on the approved branch.
3. Confirm the target is the disposable FVDC test project, not GEDDY or production.
4. Obtain explicit approval to apply the named migration.
5. Apply it once using the approved Supabase SQL workflow.
6. Inspect tables, functions, triggers, grants, and RLS policies before using the API.

The workflow migrations create workflows, workflow runs, ordered tasks, audit events, approval records, and idempotency records. The brief migration adds a backward-compatible RPC overload that stores the production brief in the initial script task payload and scopes idempotency to the brief. It also defines RPC functions for transactional workflow creation and recording approval decisions. It does not create a worker, queue, storage bucket, or publication integration.

## Live verification checklist

After the approved migrations are applied:

- Verify a real FVDC user can authenticate.
- Create a workflow for a project owned by that user.
- Verify workflow, run, tasks, event, and idempotency record are committed together.
- Retry the same idempotency key and verify no duplicate run is created.
- Reuse the same key with a different request and verify it is rejected.
- Verify another user cannot read or modify the first user's project or workflow.
- Verify script, final-video, and publication approvals are bound to exact content versions and ordered gates.
- Confirm publication approval only records a decision and never triggers a social-platform action.
- Clean up test records and record actual results.

If live credentials are absent, integration tests may be skipped. A skipped test or successful mocked CI run is not evidence of live connectivity or RLS correctness.

Until all applicable checks pass, Supabase workflow persistence remains **prepared in source, not live-verified**.
