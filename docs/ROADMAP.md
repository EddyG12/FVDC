# FVDC Roadmap

This roadmap tracks the intended user journey and distinguishes source implementation, CI verification, and live operational readiness. A feature is not considered production-ready merely because its source code exists or its CI checks pass.

## Product journey

1. Prepare the system with guided setup and lessons.
2. Write an idea, generate a script, review it, and explicitly approve the exact version.
3. Generate voice and visual assets, assemble/render the video, review it, request revisions, and download it.
4. Connect social accounts through a guided flow and publish only after explicit authorization.

## Stage 1 — Foundation and repository safety

- [x] Establish the TypeScript/Fastify API, Node.js Worker, Kotlin/Jetpack Compose Android client, and Supabase architecture.
- [x] Add GitHub Actions checks for API, Worker, Android, and disposable PostgreSQL verification.
- [ ] Enable and verify branch protection or repository rules for main.
- [ ] Keep all production changes behind reviewed pull requests and separate approvals.

## Stage 2 — Identity, projects, and data integrity

- [x] Implement authenticated project and workflow API contracts.
- [x] Add owner-scoped PostgreSQL schema and Row Level Security migration source.
- [x] Provision the dedicated FVDC Supabase project.
- [x] Confirm the live project is reachable and reports ACTIVE_HEALTHY.
- [ ] Reconcile the live migration ledger with the actual schema and repository migration files.
- [ ] Verify live authentication, project persistence, workflow persistence, and cross-user isolation.
- [ ] Apply any missing migrations only after a reviewed reconciliation plan and separate explicit production approval.

## Stage 3 — Workflow orchestration and script approval

- [x] Implement workflow/run/task/event/idempotency creation and owner-scoped reads.
- [x] Implement explicit human approval and approval ordering.
- [x] Bind script approvals to the exact latest script version.
- [x] Preserve historical script outputs and support a new revision after rejection.
- [x] Cancel pending/running downstream work and revoke leases when a script is rejected.
- [x] Verify the migration chain and lifecycle/security assertions in disposable PostgreSQL CI.
- [ ] Verify the complete lifecycle against the live Supabase project after schema reconciliation.

## Stage 4 — Worker and script generation

- [x] Implement a separate Node.js/TypeScript Worker with disabled-by-default configuration.
- [x] Implement task claiming, leases, heartbeat, retries, and recovery logic.
- [x] Implement OpenAI-primary/Gemini-fallback script provider adapters in source.
- [x] Implement immutable script output persistence and retry-safe usage accounting in source.
- [x] Implement API and Android paths for reading, reviewing, and approving a specific script version.
- [ ] Reconcile and validate the live database objects required by script generation and usage accounting.
- [ ] Configure provider credentials in an approved secret manager and verify model/pricing settings.
- [ ] Provision persistent Worker hosting and verify restart/recovery behavior.
- [ ] Enable live provider calls only after separate explicit authorization and cost controls.

## Stage 5 — Audiovisual production

- [x] Generate a real local WAV narration from the latest explicitly approved script using eSpeak-NG; persist it by workflow, owner, task, and script version.
- [x] Generate up to eight real PNG scene images from the latest explicitly approved script through a separately gated Worker adapter; persist private Storage objects and owner-scoped metadata in source.
- [x] Expose authenticated private scene-image retrieval and display generated scene previews in Android.
- [ ] Apply the visual-image migration to live Supabase only after separate explicit production approval and migration reconciliation.
- [ ] Configure image-provider and Storage credentials only after separate explicit authorization; paid image generation remains disabled by default.
- [ ] Add animation or motion generation where appropriate.
- [x] Add Android audio playback/download controls for the persisted narration WAV.
- [ ] Build video assembly, subtitles, rendering, and durable output storage.
- [ ] Add preview, feedback, and revision loops.
- [ ] Add secure video download and verify completed outputs.

## Stage 6 — Guided user experience

- [x] Establish the native Android application foundation and core workflow screens.
- [ ] Add guided installation and system preparation lessons.
- [ ] Simplify the idea-to-script flow for non-technical users.
- [ ] Add clear progress, failure recovery, notifications, previews, and downloads.
- [ ] Complete end-to-end Android device verification.
- [ ] Build the responsive web client if retained in the product scope.

## Stage 7 — Publishing and analytics

- [ ] Add supported social-platform account connections.
- [ ] Explain requested permissions and let the user revoke connections.
- [ ] Require explicit authorization for every publication.
- [ ] Record publication status, URLs, errors, and analytics.
- [ ] Add performance summaries without publishing or spending implicitly.

## Stage 8 — Release readiness

- [x] Establish automated source-level CI checks.
- [ ] Complete live integration and end-to-end tests.
- [ ] Verify backup, recovery, access controls, monitoring, and incident procedures.
- [ ] Document release, rollback, and data-recovery procedures.

## Current verified state

- Main includes the script revision lifecycle integration from PR #29.
- Android CI and API CI passed for the post-merge revision. PostgreSQL security and Worker lifecycle checks passed in the PR's disposable PostgreSQL environment.
- The repository contains Android, API, Worker, workflow, script-generation, usage-accounting, approval-gate, local narration, and gated scene-image generation source code.
- The live Supabase project is active and reachable. Its migration ledger currently reports two baseline entries named profiles_and_projects and workflow_orchestrator; the later repository migrations 004 through 008 are not recorded there.
- The live schema audit found workflow tables and baseline worker functions, but did not find workflow_script_outputs, ai_usage_records, ai_usage_alerts, fvdc_request_script_revision, or fvdc_worker_record_ai_usage.
- The live database therefore must not be treated as equivalent to the latest migration chain. Reconcile before applying anything.
- The Worker is disabled by default and does not have confirmed production hosting or provider credentials. No live AI calls are authorized.
- Voice, image/animation generation, video rendering/download, guided lessons, social publishing, and analytics are not yet complete end-to-end capabilities.
- A successful disposable CI run is not evidence that the live Supabase schema or production API is current.

## Next recommended milestone

Create a repeatable read-only Supabase schema audit, compare the live schema and migration history with the complete migration chain in a disposable database, and prepare a migration reconciliation plan. Do not apply migrations to the live project as part of this milestone.
