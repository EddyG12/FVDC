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
- [ ] Provision a dedicated FVDC Supabase project only after explicit approval.
- [ ] Apply the migration to the dedicated project after review and explicit approval.
- [ ] Verify authentication, persistence, and cross-user isolation against the real database.

## Stage 3 — API and orchestration
- Implement API contracts and validation.
- Add durable workflow state and task orchestration.
- Add idempotency, retry limits, and error handling.

## Stage 4 — Worker
- Implement persistent background processing.
- Add job claiming, status transitions, retry handling, and observability.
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
- `GET /health` is implemented and covered by automated tests.
- Project CRUD routes require a valid Supabase bearer token and forward the caller's token for RLS enforcement.
- SQL migration source exists for `profiles` and `projects`; it has not been applied.
- No Supabase project is connected, and no real database or cross-user RLS test has been performed.
- No workflow engine, worker, AI/media provider, social integration, web client, Android client, or deployment is implemented.
- A reproducible npm lockfile and GitHub branch-protection administration remain outstanding.
