# FVDC Roadmap

This roadmap describes intended work. A stage is complete only after its implementation and verification are recorded.

## Stage 1 — Foundation
- Confirm technology stack and repository conventions.
- Add application workspace structure.
- Add formatting, linting, type checks, and baseline tests.
- Establish reviewed pull-request workflow and branch protection where supported.

## Stage 2 — Identity and data
- Provision a dedicated FVDC Supabase project only after explicit approval.
- Define schema and migrations for users, projects, workflow runs, tasks, approvals, assets, and audit events.
- Implement authentication and authorization.
- Verify isolation between users and projects.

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

## Current verified repository baseline
- GitHub repository and initial documentation exist.
- Backend uses TypeScript, Fastify 5, and Node.js 22 in CI.
- The API currently exposes only `GET /health`.
- The existing health/configuration tests are retained.
- This branch adds a real loopback HTTP integration test and a proposed persistence model.
- No authentication, database, worker, AI provider, media provider, social integration, or deployment is implemented or connected.
- npm lockfile generation and GitHub branch-protection administration remain outstanding due to current tool/network permission limits.
