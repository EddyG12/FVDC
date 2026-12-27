# FVDC — Fábrica Viral de Contenido

FVDC is an independent audiovisual content-production platform for web and Android.

## Product direction

FVDC helps a user turn a video idea into a reviewable production workflow:

1. Submit a content idea.
2. Generate a script and review it.
3. Produce voice, visual assets, and an edited video.
4. Review the result and request revisions.
5. Prepare content for social platforms.
6. Require explicit human approval before any publication.
7. Track performance and learn from results.

## Product decisions

- Platforms: web and Android.
- Production mode: hybrid automation with human approval gates.
- Publication: never publish without explicit user approval.
- Project boundary: FVDC is independent from GEDDY. Do not reuse GEDDY credentials, databases, storage buckets, deployments, or secrets.

## Planned system areas

- Web application
- Android application
- Central API and orchestration
- Persistent worker for long-running jobs
- Supabase authentication, PostgreSQL, and storage (subject to later configuration)
- Specialized content agents
- Audio/video production integrations
- Human review and publication approval
- Analytics and quality evaluation

These are planned capabilities, not claims that the integrations or features are already implemented.

## Current implementation status

The repository contains a TypeScript/Fastify API foundation with an HTTP health endpoint, Supabase bearer-token verification, authenticated project CRUD routes, and a versioned SQL migration for profiles and projects. The migration has not been applied, and no live Supabase project is connected. Automated checks run through GitHub Actions.

The web client, Android client, workflow orchestrator, persistent worker, specialized agents, media integrations, publishing integrations, and production deployment are not implemented or verified.

See [docs/ROADMAP.md](docs/ROADMAP.md) for the staged status and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the proposed architecture.

## Security principles

- Never commit credentials, access tokens, private keys, or production data.
- Keep environment-specific values in local environment files or approved secret stores.
- Commit only placeholder variable names in `.env.example`.
- The API uses the Supabase anon key with the authenticated user's bearer token; it does not require or consume a service-role key.
- Keep FVDC resources separate from GEDDY.
- Review changes before merging into the default branch.
- Keep development, testing, and production resources separate.
