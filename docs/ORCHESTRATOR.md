# FVDC — Orchestrator foundation

## Implemented in this stage

- Authenticated API endpoints to create and list workflow runs.
- Workflow creation delegates to one PostgreSQL RPC transaction so the workflow, run, ordered tasks, audit event, and idempotency record are committed together.
- Supported initial stages: `script`, `voice`, `visuals`, and `assembly`.
- Idempotency is scoped to the authenticated owner. Reusing a key with a different project or stage list is rejected.
- Run-state transition rules and bounded retry-delay calculation are isolated in a domain module.
- Human approval records are bound to a content version. Script, final-video, and publication approvals are separate gates. Final-video approval requires an approved script; publication approval requires an approved final video and an explicit destination.
- Publication approval records a decision only. It does not publish or call a social platform.

## API

- `GET /workflows`: list workflow runs visible to the authenticated user.
- `POST /workflows`: create a run. Required fields: `project_id`, `idempotency_key` (8–160 chars), and `stages`.
- `POST /workflow-runs/:id/approvals`: record a decision for `script`, `final_video`, or `publication`, tied to `content_version`. Publication requires `destination`.

Every endpoint requires a verified Supabase user access token. The API forwards that token with the FVDC publishable key; ownership is checked by PostgreSQL RLS and the RPC's explicit authenticated-owner checks.

## Boundaries and pending work

- This migration is source code only. It has not been applied to the Supabase project.
- No live database, RLS, authentication, idempotency, or RPC behavior has been verified against Supabase yet.
- A persistent worker, safe task claiming/leases, task execution, retry scheduling, cancellation endpoints, and automatic state advancement are not implemented in this stage.
- The approval RPC records a decision only while the run is in `waiting_approval`. A future worker/control-plane transition must set that state only after producing and freezing the corresponding content version.
- No AI/media provider, queue, storage bucket, external service, or social publishing integration is connected.
- Publication always remains a separate human-approved action and is not executed by this API.
