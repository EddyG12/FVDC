# Supabase Edge API — Production Readiness Plan

## Current verified state

Read-only inspection of the dedicated FVDC Supabase project on 2026-12-27 found:

- Supabase project status: `ACTIVE_HEALTHY`.
- No Supabase Edge Functions are currently deployed.
- The production migration ledger contains only `20261227171841_profiles_and_projects` and `20261227172822_workflow_orchestrator`.
- The repository contains nine migrations in total; seven later migrations (`20261227172900` through `20261227173500`) are not recorded as applied in production.
- Existing production project/workflow data is present. Do not reset, truncate, or recreate project/workflow tables.
- The Supabase Edge Function source and Android API base-URL integration were merged in PR #32 (merge commit `7d74c70f67e72b254fbb33fc3d771356b31065ca`). The source being merged does not mean the function has been deployed.
- The script-generation and approval-gate implementation was merged in PR #28. It remains inactive in production until its database dependencies and Worker runtime are safely enabled.

This document is a preparation checklist only. It does not authorize or perform production changes.

## Required sequence before cutover

### 1. Reconcile the database migration history

- Compare the complete SQL of all nine repository migrations with the live schema, policies, triggers, functions, grants, and migration ledger.
- Validate the full migration chain against a disposable PostgreSQL database using the same PostgreSQL major version.
- Confirm that the seven later migrations can be applied in order without recreating or overwriting existing production objects or data.
- Resolve any drift with a reviewed, forward-only reconciliation migration.
- Do not run `supabase db push`, `supabase migration repair`, or apply an isolated later migration until this review is complete.
- Take and verify a recoverable database backup before any separately approved production migration.

### 2. Review and deploy the Edge Function only after the database is ready

- Review the merged source under `supabase/functions/fvdc-api/` on the current `main` branch.
- Confirm the configured Edge Function name is `fvdc-api` and review its runtime settings before deployment.
- Deploy function `fvdc-api` with `verify_jwt = false` only if the handler continues to validate the caller's bearer token through Supabase Auth before every protected route.
- Use the Supabase runtime's named publishable key (`SUPABASE_PUBLISHABLE_KEYS`, entry `default`). The handler also retains single-key and legacy anon-key fallbacks for compatibility.
- Never place a Supabase secret/service-role key in Android, GitHub build variables, API responses, or logs.
- Do not enable the Worker or AI providers as part of this API cutover.

### 3. Verify the deployed API without changing user data

Run these checks after deployment:

1. `GET /functions/v1/fvdc-api/health` returns HTTP 200.
2. `GET /functions/v1/fvdc-api/projects` without a bearer token returns HTTP 401.
3. The same request with an invalid/expired token returns HTTP 401.
4. An authenticated test account can read only its own projects and workflows.
5. Script-output reads are owner-scoped and return no other user's content.
6. The script approval gate blocks progression until the exact script version is explicitly approved.
7. Publication approval requires an explicit destination and never publishes automatically.

Use a dedicated test account and a non-production environment for write-path tests. Do not create/delete test records in production as part of a smoke test.

### 4. Validate Android connectivity

- Keep the Android API base URL set to `https://opcotqfcycuhdhtcrhar.supabase.co/functions/v1/fvdc-api`.
- Confirm the Android app sends the signed-in user's access token as a bearer token.
- Confirm the public publishable key is configured through the existing Android build configuration.
- Install and test the debug APK against the deployed Edge Function only after the API smoke tests pass.

### 5. Preserve rollback while validating the cutover

- Do not alter or retire the existing Vercel production deployment as part of this preparation.
- Keep the existing production rollback path available during the verification window.
- If the Supabase API fails, restore the Android API base URL to the previously verified endpoint in a reviewed build.
- Retire or modify Vercel only after explicit authorization and successful verification of Supabase API, Android, authentication, ownership, and approval-gate checks.

## Explicitly out of scope for this preparation

- No production migration or SQL execution.
- No Edge Function deployment.
- No changes to Supabase secrets or authentication settings.
- No Vercel project deletion, disconnection, or production deployment changes.
- No Worker activation, AI-provider calls, or external publishing.
