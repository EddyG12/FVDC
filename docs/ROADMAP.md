# FVDC Roadmap

This roadmap describes intended work. A stage is complete only after its implementation and verification are recorded.

## Stage 1 — Foundation
- [x] Confirm technology stack and repository conventions.
- [x] Add API workspace structure.
- [x] Add type checks and baseline automated tests.
- [ ] Establish reviewed pull-request workflow and branch protection where supported.

## Stage 2 — Identity and data
- [x] Add versioned SQL migration for profiles and projects with owner-scoped Row Level Security.
- [x] Add bearer-token verification and project CRUD API routes.
- [x] Keep Supabase configuration optional until a dedicated project is approved.
- [x] Provision a dedicated FVDC test Supabase project and configure the publishable-key environment variables.
- [ ] Apply the identity and workflow migrations after explicit approval.
- [ ] Verify authentication, persistence, and cross-user isolation against the real database.

## Stage 3 — API and orchestration
- [x] Add authenticated workflow creation and listing API contracts.
- [x] Add transactional workflow/run/task/event/idempotency creation RPC source.
- [x] Add owner-scoped workflow schema and RLS policy source.
- [x] Add run-state rules, bounded retry-delay calculation, and human approval RPC source.
- [ ] Apply migrations and verify RPC, idempotency, approvals, and RLS against the live FVDC database.
- [ ] Add worker-driven state transitions and task lifecycle endpoints.

## Stage 4 — Worker
- Implement persistent background processing.
- Add safe job claiming, leases, retry scheduling, and status transitions.
- Verify restart recovery and duplicate-delivery behavior.

## Stage 5 — Specialized production agents
- Script generation and review.
- Voice generation.
- Image and visual generation.
- Video assembly, subtitles, and rendering.
- Human review and revision loops.

## Stage 6 — Clients
- Build responsive web application.
- Build Android application.
- Add project status, previews, notifications, and approval screens.

## Stage 7 — Publishing and analytics
- Add platform integrations only after permissions and terms are reviewed.
- Require explicit approval for every publication.
- Record publication outcomes and analytics.

## Stage 8 — Release readiness
- Run unit, integration, security, and end-to-end tests.
- Verify backups, recovery, access controls, and operational monitoring.
- Document release and rollback procedures.

## Current implementation status
- Backend foundation: TypeScript, Fastify 5, Node.js 22 in CI.
- `GET /health` and project CRUD routes exist.
- Project and workflow routes require a verified Supabase bearer token and forward the caller's token for RLS enforcement.
- Workflow creation uses a PostgreSQL RPC source designed to create workflow, run, ordered tasks, event, and idempotency record atomically.
- The workflow schema and RPCs exist only as an unapplied migration.
- Unit tests cover workflow transition rules, retry-delay calculation, API validation, and request forwarding using mocked fetch.
- Live Supabase authentication, migration, persistence, RPC, approval, idempotency, and cross-user RLS behavior have not yet been demonstrated.
- No persistent worker, AI/media provider, social integration, web client, Android client, or deployment is implemented.
- A reproducible npm lockfile and GitHub branch-protection administration remain outstanding.
