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
- [x] Correct approval ordering so later rejection invalidates earlier approval and bind video approval to its source script version.
- [x] Execute both migrations and the documented security/regression assertions in disposable PostgreSQL 16 in GitHub Actions.
- [ ] Apply migrations and verify RPC, idempotency, approvals, and RLS against the live FVDC database.
- [ ] Add worker-driven state transitions and task lifecycle endpoints.

## Stage 4 — Worker
- [x] Add a separate Node.js Worker runtime with safe disabled-by-default configuration.
- [x] Add atomic task claiming, worker lease tokens, heartbeat, bounded retry scheduling, and expired-lease recovery SQL.
- [x] Gate task progression on script and final-video approvals; publication approval remains non-executing.
- [x] Add disposable PostgreSQL lifecycle verification and Worker CI.
- [x] Implement the script-generation handler, OpenAI primary/Gemini fallback adapters, immutable script outputs, and retry-safe usage persistence in PR #28.
- [x] Display generated scripts in Android and bind the approval action to the visible content version.
- [ ] Merge and verify PR #28 before applying its migration to live Supabase.
- [ ] Apply the Worker migration to live FVDC Supabase only after separate approval.
- [ ] Provision the dedicated Worker login and choose persistent hosting.
- [ ] Verify the deployed Worker restart/recovery behavior in its actual runtime.

## Stage 5 — Specialized production agents
- [x] Implement script generation and manual review gate in PR #28; live activation pending.
- Voice generation.
- Image and visual generation.
- Video assembly, subtitles, and rendering.
- Human review and revision loops.

## Stage 6 — Clients
- [ ] Build responsive web application.
- [ ] Complete Android application, device testing, and release readiness.
- [ ] Add project status, previews, notifications, and approval screens.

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
- GET /health and project CRUD routes exist.
- Project and workflow routes require a verified Supabase bearer token and forward the caller's token for RLS enforcement.
- Workflow creation uses a PostgreSQL RPC designed to create workflow, run, ordered tasks, event, and idempotency record atomically.
- Workflow schema and RPCs are present as migrations and have been executed successfully in a disposable PostgreSQL 16 CI service.
- Approval RPC enforces latest-decision semantics and links final-video approval to its source script version; regression assertions pass in disposable PostgreSQL.
- API typecheck, unit/HTTP tests, and build passed in PR CI and post-merge CI.
- Live Supabase migration, authentication, persistence, RPC, approval, idempotency, and cross-user RLS behavior have not yet been demonstrated.
- A persistent Worker foundation and script-generation handler exist in source; the Worker remains disabled by default and has no production hosting or credentials.
- OpenAI/Gemini provider adapters, script generation, owner-scoped script storage, non-blocking usage ledger/alerts, and manual approval transition are implemented in PR #28. The PR must be merged; migrations are not applied live, credentials/prices/worker hosting are not configured, and no AI calls have been made.
- The initial native Android client uses Kotlin, Jetpack Compose, Supabase Auth HTTP endpoints, Android Keystore-backed session storage, and the existing FVDC API contracts. Device verification is pending.
- Social integrations, web client, and production deployment are not implemented.
- A reproducible npm lockfile and GitHub branch-protection administration remain outstanding.
- See `docs/WORKER.md` and `docs/AI-USAGE-MONITORING.md` for operational boundaries.
