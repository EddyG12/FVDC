# FVDC Roadmap

This roadmap describes intended work. A stage is complete only after its implementation and verification are recorded.

## Stage 1 — Foundation
- Confirm technology stack and repository conventions.
- Add application workspace structure.
- Add formatting, linting, type checks, and baseline tests.
- Establish reviewed pull-request workflow and branch protection where supported.

## Stage 2 — Identity and data
- [x] Add versioned SQL migration for profiles and projects with owner-scoped Row Level Security.
- [x] Add bearer-token verification and project CRUD API routes.
- [ ] Provision a dedicated FVDC Supabase project only after explicit approval.
- [ ] Apply the migration to the dedicated project.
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
- Backend: TypeScript, Fastify 5, Node.js 22 in CI.
- `GET /health` remains available.
- Project CRUD routes require a valid Supabase bearer token and use the caller's token for RLS enforcement.
- SQL migration source exists for `profiles` and `projects`.
- No Supabase project is connected and no migration has been applied.
- No workflow engine, worker, AI/media provider, social integration, web client, Android client, or deployment is implemented.
- npm lockfile generation and GitHub branch-protection administration remain outstanding.
