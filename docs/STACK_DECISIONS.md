# FVDC — Initial stack decision

Status: proposed foundation for review. This document does not authorize external services or deployment.

## Backend

- Runtime: Node.js 22 LTS
- Language: TypeScript
- HTTP framework: Fastify 5
- Tests: Node.js test runner through tsx
- Type checking and build: TypeScript compiler
- CI: GitHub Actions

## Scope of this foundation

The first API slice provides only `GET /health`, validated local configuration, and automated checks. It has no database, authentication, AI provider, media provider, queue, or publication capability.

## Deferred decisions

The following remain open and require a separate review before implementation:

- Supabase project and database schema
- Authentication and authorization
- Worker runtime and durable queue
- AI provider and spending controls
- Web and Android frameworks
- Hosting, monitoring, backups, and deployment

FVDC must remain isolated from GEDDY credentials, databases, storage, deployments, and secrets.
