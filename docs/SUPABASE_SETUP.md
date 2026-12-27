# FVDC — Supabase setup runbook

## Purpose and scope

This runbook prepares a dedicated Supabase project for FVDC. It is not permission to create the external project, choose a paid plan, configure GitHub secrets, or apply a database migration. Each of those actions requires separate approval.

FVDC must remain isolated from GEDDY: do not reuse its Supabase organization, project, database, storage, credentials, users, or deployment environment.

## Decisions to make before project creation

- **Project name:** `fvdc-test` for the initial development and verification environment.
- **Environment:** disposable test data only. Do not use production content or personal data.
- **Plan:** evaluate the currently available Free tier first. Confirm current quotas, inactivity-pause behavior, backups, and limits in the Supabase dashboard before proceeding. Do not upgrade or enter payment details without explicit approval.
- **Region:** compare the regions actually offered in the dashboard and choose one close to the expected users and backend. São Paulo is a candidate for Ecuador, not a pre-approved selection. Region selection is difficult to change after creation, so verify before confirming.
- **Database:** a new PostgreSQL database owned by the FVDC project.
- **Storage:** leave buckets unconfigured until the media-storage design and access policies are reviewed.

## Creation checklist — manual action, separate approval required

When creation is explicitly authorized:

1. Sign in to Supabase using the account intended to own FVDC.
2. Create a new project; do not select or import an existing GEDDY project.
3. Set the project name to `fvdc-test` and choose the approved organization, region, and plan.
4. Generate a unique database password and store it in a password manager. Do not send it in chat, commit it, or put it in a screenshot.
5. Wait for provisioning to finish.
6. Record the project URL and public anon/publishable key in a secure password manager temporarily, ready for the separately approved configuration step.
7. Do not expose the database password or any secret/service-role key to the browser, Android app, Git repository, issue tracker, or logs.

Do not proceed to migration or GitHub secret configuration merely because project creation succeeded.

## Credentials and application boundary

The current FVDC API expects only:

- `SUPABASE_URL`: the HTTPS URL of the dedicated FVDC project.
- `SUPABASE_ANON_KEY`: the public anon key for that same project.

The API verifies each user's bearer token with Supabase Auth and forwards that user's token to the Data API. PostgreSQL Row Level Security remains the ownership boundary.

Never add `service_role`, a database password, or another privileged secret to the web client, Android client, `.env.example`, source control, or client-side build variables. Never reuse GEDDY credentials.

GitHub Actions secrets should be configured only after the FVDC project exists and the user separately authorizes the configuration. Use repository/environment-scoped secrets with the narrowest practical access. Do not print secret values in workflow logs.

## Migration gate — separate approval required

The current migration is:

`supabase/migrations/20261227000100_profiles_and_projects.sql`

Before applying it:

1. Verify the Supabase dashboard URL and project reference belong to FVDC.
2. Review the complete SQL diff on the approved branch.
3. Confirm the target is the disposable FVDC test project, not GEDDY or production.
4. Obtain explicit approval to apply this exact migration.
5. Apply it once using the approved Supabase SQL workflow.
6. Inspect the resulting `profiles` and `projects` tables, triggers, grants, and RLS policies before using the API.

Do not create additional workflow, task, asset, approval, or publication tables as part of this initial connection.

## Test-user and RLS verification

After the migration is approved and applied, create two separate test users in the FVDC test project. Keep their credentials private. Obtain short-lived access tokens through the normal Supabase Auth sign-in flow.

Run the existing opt-in integration test only against the disposable FVDC test project, with these variables available only to the test process:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `FVDC_SUPABASE_TEST_USER_A_TOKEN`
- `FVDC_SUPABASE_TEST_USER_B_TOKEN`

The test must demonstrate that user A can create and access their project while user B cannot list, read, update, or delete it. Confirm test cleanup removes the created project. If credentials are absent, the integration test is skipped; a skipped test is not evidence of live connectivity or RLS correctness.

## Completion criteria

Do not mark Supabase as connected until all of the following are evidenced:

- Dedicated FVDC project exists and its identity is verified.
- Approved migration is applied to that project.
- API authentication succeeds with a real FVDC user.
- Project create/read/update/delete operations work as expected.
- Two-user RLS isolation test passes against the real project.
- No GEDDY resource or privileged key is used.
- Test data is cleaned up and results are recorded.

Until then, FVDC Supabase status remains **prepared, not connected**.
