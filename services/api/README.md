# FVDC API

The API retains the local health endpoint and adds an authenticated project-management foundation backed by a dedicated Supabase project. Supabase remains optional during local development; project routes return HTTP 503 until the FVDC-specific connection is configured.

## Requirements

- Node.js 20 or newer
- npm

## Local development

From this directory:

```bash
npm install
npm run dev
```

The API listens on `127.0.0.1:3000` by default. Keep the default local bind address until deployment controls and authentication have been reviewed.

## Configuration

- `HOST`: bind address (default: `127.0.0.1`)
- `PORT`: port from 1 to 65535 (default: `3000`)
- `LOG_LEVEL`: reserved for future logger configuration (default: `info`)
- `SUPABASE_URL`: URL of a dedicated FVDC Supabase project
- `SUPABASE_ANON_KEY`: public/anon key for that same FVDC project

Both Supabase values must be provided together. The API verifies bearer tokens with Supabase Auth and forwards the user's access token to the Supabase Data API so PostgreSQL Row Level Security remains the authorization boundary. The service-role key is neither required nor accepted by this implementation.

Do not configure these values until a dedicated FVDC Supabase project has been created and explicitly approved. Never reuse GEDDY credentials. Do not put real values in `.env.example`.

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

## Checks

```bash
npm test
npm run typecheck
npm run build
```

The test suite covers the health endpoint, configuration validation, HTTP startup, and the project routes' unconfigured/unauthenticated boundaries. End-to-end persistence and cross-user RLS tests require an isolated Supabase test project and are not claimed as passing here.
