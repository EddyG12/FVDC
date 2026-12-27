# FVDC — Persistent Worker

## Delivered in Level 10 foundation

The Worker is a separate Node.js process under `services/worker`. It uses a direct PostgreSQL connection and a dedicated database role; it does not reuse user bearer tokens, the Supabase publishable key, or a service-role key.

Implemented lifecycle operations:

- Atomic task claim with `FOR UPDATE SKIP LOCKED`.
- Worker identity and per-claim lease token.
- Lease heartbeat and stale-token rejection.
- Completion and bounded retry/failure recording.
- Expired-lease recovery after process loss.
- Ordered task execution: a later position cannot be claimed while an earlier task is not completed.
- Workflow creation requires `script` as the first stage and `assembly` as the last stage, so the mandatory human approval gates cannot be omitted or reordered. Optional `voice` and `visuals` stages must retain production order.
- Workflow pauses after `script` and `assembly` until the corresponding human approval.
- Script approval resumes production; final-video approval completes the production run. Publication approval remains a record only and never calls a social platform.
- Worker defaults to disabled and has no production task handlers registered in this foundation release. It will not claim work until handlers are added in a later agent/provider stage.

## Runtime configuration

Configure these values only in the eventual Worker hosting environment:

- `FVDC_WORKER_ENABLED=true`
- `FVDC_WORKER_DATABASE_URL`: direct PostgreSQL connection string for a dedicated login that is a member of `fvdc_worker`.
- `FVDC_WORKER_ID`: stable operational identifier (optional; generated if omitted).
- `FVDC_WORKER_POLL_INTERVAL_MS`: default 2000.
- `FVDC_WORKER_LEASE_SECONDS`: default 60; accepted range 15–3600.
- `FVDC_WORKER_CONCURRENCY`: default 2; accepted range 1–16.

The migration creates `fvdc_worker` as a NOLOGIN role and grants it execute access only to the lifecycle functions. After the migration has been separately reviewed and applied, a database administrator must provision a login and grant membership, for example:

```sql
create role fvdc_worker_login login password '<generated-secret>';
grant fvdc_worker to fvdc_worker_login;
```

Use a generated secret in the database administration interface; never commit it, put it in an Actions log, or send it in chat. Prefer the Supabase direct connection or session pooler connection details appropriate for the selected runtime. Do not use the publishable key or service-role key as a PostgreSQL password.

## Safety boundaries

- No database migration in this PR is applied to the live `fvdc-test` project.
- No Worker database credential has been created or configured.
- No hosting provider is selected or provisioned.
- No AI, media-generation, or social-publishing handlers are included.
- An absent handler is never claimed; the process remains idle.
- A lease token is required for heartbeat, completion, and failure updates.
- The dedicated Worker role has execute permission on lifecycle functions only; it has no direct table access. Anonymous and authenticated application roles cannot execute Worker lifecycle functions.
- A stale or expired lease cannot complete a task.
- Publication approval does not publish content.

## Local checks

From `services/worker`:

```sh
npm install
npm run typecheck
npm test
npm run build
```

PostgreSQL lifecycle verification is run only against the disposable PostgreSQL 16 service in GitHub Actions. It does not connect to the FVDC Supabase project.
