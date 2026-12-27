# FVDC — Orchestrator foundation

## Implemented

- Authenticated API endpoints to create and list workflow runs.
- Workflow creation delegates to one PostgreSQL RPC transaction so the workflow, run, ordered tasks, audit event, and idempotency record are committed together.
- Every new production uses the canonical ordered stages: `script`, `voice`, `visuals`, and `assembly`. The database wrapper rejects partial or reordered pipelines.
- Idempotency is scoped to the authenticated owner. Reusing a key with a different project or stage list is rejected.
- Run-state transition rules and bounded retry-delay calculation are isolated in a domain module.
- Human approval records are separate for `script`, `final_video`, and `publication`.
- The latest decision governs each approval gate. A later rejection invalidates an earlier approval.
- A final-video approval records the exact source script version. Publication is blocked if the video is no longer based on the latest approved script version.
- Publication approval records a decision only. It does not publish or call a social platform.

## API

- `GET /workflows`: list workflow runs visible to the authenticated user.
- `GET /workflow-runs/:id/status`: return the owner-scoped run, ordered tasks, recent audit events, and approval decisions for live progress display.
- `POST /workflows`: create a run. Required fields: `project_id`, `idempotency_key` (8–160 chars), `stages`, and `brief` (10–5000 non-whitespace characters). The brief is stored in the first script task payload; the brief participates in the idempotency identity.
- `POST /workflow-runs/:id/approvals`: record a decision for `script`, `final_video`, or `publication`, tied to `content_version`. Publication requires `destination`.

Every endpoint requires a verified Supabase user access token. The API forwards that token with the FVDC publishable key; ownership is checked by PostgreSQL RLS and the RPC's explicit authenticated-owner checks.

## Verification record

The migrations were executed against a disposable PostgreSQL 16 service in GitHub Actions, not against the FVDC Supabase project.

- PostgreSQL migration/security run `52097573208`: success.
- API CI run `52097573153`: success.
- Post-merge API CI run `52097744049`: success.
- Regression assertions cover schema/RLS presence, selected grants, anonymous RPC denial, authenticated RPC access, idempotent workflow creation, conflicting reuse of an idempotency key, rejection invalidating prior script/video approvals, and stale source-script version blocking publication.

These results validate the migration and assertions in the disposable test database. They do not establish live Supabase authentication, persistence, RPC execution, or RLS behavior.

## Boundaries and pending work

- The migrations are source code in the repository and have **not** been applied to the Supabase project.
- No live database, RLS, authentication, idempotency, or RPC behavior has been verified against Supabase.
- A persistent worker, safe task claiming/leases, task execution, retry scheduling, and automatic state advancement are implemented in source. Cancellation endpoints, operational deployment, and end-to-end production validation remain pending.
- A future worker/control-plane transition must set `waiting_approval` only after producing and freezing the corresponding content version.
- No AI/media provider, queue, storage bucket, external service, or social publishing integration is connected.
- Publication always remains a separate human-approved action and is not executed by this API.


## Persistent Worker foundation (Level 10)

- A separate Node.js Worker process lives in `services/worker` and uses a direct PostgreSQL connection with a dedicated `fvdc_worker` role, not user tokens or Supabase API keys.
- Lifecycle RPCs atomically claim ordered tasks with `FOR UPDATE SKIP LOCKED`, issue lease tokens, renew heartbeats, record completion/failure, and recover expired leases.
- Retry delay is exponential and capped at 15 minutes; database retry scheduling and max-attempt enforcement remain authoritative.
- Completing `script` pauses the run for script approval; approval resumes queued work. Completing `assembly` pauses for final-video approval; approval completes the production run. Publication approval is a record only.
- No production task handlers are registered yet. The Worker defaults to disabled and remains idle when there are no handlers.
- The migration remains unapplied to live Supabase. A database administrator must separately provision a login as a member of `fvdc_worker`, and hosting must be selected later.
- See `docs/WORKER.md` for configuration and operational boundaries.
