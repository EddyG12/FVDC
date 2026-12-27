# FVDC — Stack decisions

Status: foundational choices are implemented in the repository. External services and deployment remain subject to separate approval.

## Backend

- Runtime: Node.js 22 in CI; package supports Node.js 20 or newer.
- Language: TypeScript.
- HTTP framework: Fastify 5.
- Tests: Node.js test runner through tsx.
- Type checking and build: TypeScript compiler.
- CI: GitHub Actions.

## Implemented API foundation

- `GET /health` provides a local service health response.
- Supabase bearer tokens are verified through Supabase Auth.
- Project CRUD routes use the authenticated user's access token against the Supabase Data API, preserving PostgreSQL RLS as the data authorization boundary.
- A versioned SQL migration defines profiles, projects, triggers, grants, and owner-scoped RLS policies.
- Supabase configuration is optional for local development; project routes remain unavailable until both the FVDC URL and anon key are configured.

## Decisions still deferred

The following require further implementation and/or explicit approval:

- Provisioning and configuring a dedicated FVDC Supabase project.
- Applying the SQL migration and validating it against a real database.
- Real-user persistence and cross-user RLS integration tests.
- Worker runtime, durable queue, and workflow orchestration.
- AI provider selection and spending controls.
- Web and Android frameworks and clients.
- Hosting, monitoring, backups, and deployment.

## Credential boundary

The API consumes only `SUPABASE_URL` and `SUPABASE_ANON_KEY`. It forwards the authenticated user's bearer token so RLS evaluates the caller's identity. It does not read or require `SUPABASE_SERVICE_ROLE_KEY`; privileged credentials must not be placed in the client or this API configuration.

FVDC must remain isolated from GEDDY credentials, databases, storage, deployments, and secrets.
