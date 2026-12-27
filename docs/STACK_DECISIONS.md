# FVDC — Stack decisions

Status: foundational API, orchestration source, persistent Worker foundation, and the first Android client implementation are present. External services, live migration execution, and deployment remain subject to separate approval.

## Backend
- Runtime: Node.js 22 in CI; package supports Node.js 20 or newer.
- Language: TypeScript.
- HTTP framework: Fastify 5.
- Tests: Node.js test runner through tsx.
- Type checking and build: TypeScript compiler.
- CI: GitHub Actions.

## Android client
- Platform: native Android.
- Language: Kotlin 2.0.21.
- UI: Jetpack Compose with Material 3.
- Build: Android Gradle Plugin 8.7.3 and Gradle 8.11.1.
- HTTP: OkHttp.
- Authentication: Supabase Auth HTTP endpoints using the publishable key and user credentials.
- Session storage: AES-GCM encryption backed by Android Keystore.
- API access: authenticated HTTPS requests to the FVDC API.
- Android CI: unit tests and debug APK assembly through GitHub Actions.
- The app does not use a service-role key, connect directly to PostgreSQL, or publish content.

## Implemented API foundation
- `GET /health` provides a local service health response.
- Supabase bearer tokens are verified through Supabase Auth.
- Project CRUD routes use the authenticated user's access token against the Supabase Data API, preserving PostgreSQL RLS as the data authorization boundary.
- Workflow routes require the same verified user context.
- Workflow creation is designed around one PostgreSQL RPC transaction that creates the workflow, run, ordered tasks, audit event, and idempotency record.
- Approval RPC source records script, final-video, and publication decisions against a content version. It does not publish content.
- Versioned SQL source migrations define identity/project tables and the workflow orchestration tables, RPCs, grants, and owner-scoped RLS policies.

## Supabase configuration
- The API expects `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`.
- The dedicated FVDC test project and GitHub Actions variables have been configured.
- Neither migration is confirmed applied, and live authentication, RPC execution, persistence, idempotency, approvals, and RLS remain unverified.
- Android build configuration reads `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` plus `FVDC_API_BASE_URL`; the client requires HTTPS and keeps all values out of source control.

## Decisions still deferred
- Production AI provider selection, model routing, and spending controls.
- Voice, image, video, and rendering providers.
- Responsive web client.
- Hosting, monitoring, backups, and deployment.
- Android production signing, push notifications, offline synchronization, and store distribution.

## Credential boundary
The API forwards the authenticated user's bearer token with the FVDC publishable key so RLS evaluates the caller's identity. It does not read or require a service-role or secret key; privileged credentials must not be placed in the client or this API configuration.

FVDC must remain isolated from GEDDY credentials, databases, storage, deployments, and secrets.
