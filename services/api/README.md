# FVDC API

The API provides a local health endpoint and authenticated project-management routes designed for a dedicated FVDC Supabase project. Supabase remains optional during local development; project routes return HTTP 503 until the FVDC-specific connection is configured.

## Requirements

- Node.js 22
- npm

## Local development

From this directory:

```bash
npm install --no-audit --no-fund
npm run dev
```

The API listens on `127.0.0.1:3000` by default. Keep the default local bind address until deployment controls and authentication have been reviewed.

## Configuration

- `HOST`: bind address (default: `127.0.0.1`)
- `PORT`: port from 1 to 65535 (default: `3000`)
- `LOG_LEVEL`: reserved for future logger configuration (default: `info`)
- `SUPABASE_URL`: URL of a dedicated FVDC Supabase project
- `SUPABASE_PUBLISHABLE_KEY`: publishable API key for that same FVDC project
- `SUPABASE_ANON_KEY`: legacy anon-key fallback for existing deployments during migration

Set `SUPABASE_URL` and one public key together. The API prefers `SUPABASE_PUBLISHABLE_KEY` and accepts `SUPABASE_ANON_KEY` only as a compatibility fallback. The URL must use HTTPS. The API verifies bearer tokens with Supabase Auth and forwards the user's access token to the Supabase Data API so PostgreSQL Row Level Security remains the authorization boundary. Requests have a 10-second timeout, do not follow redirects, and are restricted to the projects REST resource.

The API does not read, require, or accept a secret/service-role key. Do not add privileged credentials to the client, API environment, or repository. Do not put real values in `.env.example`. Never reuse GEDDY credentials.

## Supabase setup runbook

See [the dedicated FVDC Supabase setup runbook](../../docs/SUPABASE_SETUP.md) for the creation gate, credential boundaries, migration approval, and real RLS verification sequence. The runbook does not authorize external changes.

## Project API

All project routes require `Authorization: Bearer <Supabase access token>`.

- `GET /projects`: list the authenticated user's projects.
- `POST /projects`: create a project with `name` and optional `description`.
- `GET /projects/:id`: retrieve one owned project.
- `PATCH /projects/:id`: update `name`, `description`, or `status` (`active` / `archived`).
- `DELETE /projects/:id`: delete one owned project.

The API never accepts an owner ID from the client as an authority. It derives the user identity from the verified access token; the database RLS policies enforce ownership on every query.

## Database migration

The migration in `supabase/migrations/` creates `profiles` and `projects`, timestamp triggers, profile creation for new auth users, indexes, grants, and owner-scoped RLS policies.

The migration is source code only. It has **not** been applied to any database. Apply it only to a dedicated FVDC Supabase project after separate approval and review.

## Health check

```bash
curl http://127.0.0.1:3000/health
```

Expected response: `{"status":"ok","service":"fvdc-api"}`.

## Automated checks

From this directory:

```bash
npm run typecheck
npm test
npm run build
```

The regular suite uses mocked Supabase responses and does not prove live database persistence. An opt-in integration test checks project isolation between two real users and cleans up its test project. Run it only against a disposable, dedicated FVDC test project after its migration has been separately approved and applied.

Set these environment variables only in the test process or a secure local environment:

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY` (or legacy `SUPABASE_ANON_KEY`)
- `FVDC_SUPABASE_TEST_USER_A_TOKEN`
- `FVDC_SUPABASE_TEST_USER_B_TOKEN`

Both test users must be authenticated users in the dedicated FVDC test project. The test creates a project as user A, confirms user B cannot list, read, update, or delete it, and removes the test project as user A. No secret/service-role key is used. If the four variables are not present, the integration test is skipped.

The CI workflow currently installs dependencies with npm. A committed lockfile is still outstanding before switching CI to `npm ci`.
