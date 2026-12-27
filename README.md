# FVDC — Fábrica Viral de Contenido

FVDC is an audiovisual content-production platform for Android, with a central API and a separate background worker. The product is designed so a person without technical experience can turn an idea into a complete video through a guided workflow.

## Product journey

1. **Prepare your system:** guided setup and learning materials inside FVDC.
2. **Write your idea:** generate a script, review it, and explicitly approve the exact version.
3. **See your idea as a video:** generate voice and visual assets, assemble and render the video, review it, request changes, and download it.
4. **Publish your video:** connect social accounts through a guided flow and require explicit authorization before every publication.

Human approval is a required workflow gate. A rejected script must stop downstream work; every new script revision requires a new explicit approval. Publication must never happen implicitly.

## Current architecture

- **Android:** Kotlin and Jetpack Compose client.
- **API runtime:** Supabase Edge Function using TypeScript/Deno; validates Supabase Auth sessions and handles projects, workflow requests, approvals, and reads.
- **Local API harness:** Fastify remains available for local development and Node.js integration tests.
- **Worker:** Node.js and TypeScript; separate task-processing runtime, disabled by default.
- **Data:** Supabase Auth and PostgreSQL with owner-scoped Row Level Security.
- **Automation:** GitHub Actions for API, Worker, Android, and disposable PostgreSQL verification.
- **Deployment:** the production API target is the Supabase Edge Function `fvdc-api`; migration and deployment operations remain separately controlled.

## Implementation status

### Implemented in the repository

- Android application and authenticated API integration.
- API health, project, and workflow foundations.
- Workflow/run/task/event/idempotency database migrations.
- Human approval RPC and version-bound approval logic.
- Script-generation handler with OpenAI primary and Gemini fallback adapters.
- Immutable script outputs, usage accounting, retry-safe persistence, and script revision lifecycle in SQL/source.
- Free deterministic narration/SSML and visual-scene planning handlers that read only the latest explicitly approved script.
- Automated API, Worker, Android, and disposable PostgreSQL checks.

### Not yet verified or operational in production

- The live Supabase migration history and schema are not fully reconciled with migrations 004 through 008.
- Live script-output and AI-usage tables/functions are missing from the current database audit.
- The Worker remains disabled and has no confirmed persistent production hosting or provider credentials.
- No live AI provider calls have been enabled or verified.
- Local WAV narration synthesis and private per-scene PNG generation are implemented in source. A guarded FFmpeg assembly handler now combines the approved narration and matching scene images, burns in scene-heading subtitles, and writes a private MP4 with a SHA-256 content version.
- Authenticated API routes and Android source support final MP4 preview, download, and explicit `final_video` approval bound to the exact file hash.
- Video assembly remains disabled by default and requires FFmpeg plus a separate explicit runtime opt-in. The new video-output migration is source-only; live database, API deployment, Worker activation, and device-level playback have not been verified.
- A responsive web client, social account connections, authorized publishing, and analytics remain pending.

A successful CI run proves the tested source works in the disposable CI environment; it does not prove that the live Supabase project or deployed API has the same revision or schema.

## Safety and cost boundaries

- Never commit credentials, access tokens, private keys, database passwords, or production data.
- Keep privileged Supabase credentials out of Android, browser clients, API logs, and source control.
- Keep FVDC resources separate from GEDDY. Do not reuse GEDDY credentials, databases, storage, deployments, or secrets.
- Keep the Worker disabled until its database schema, hosting, credentials, retries, and cost controls are verified.
- Do not activate paid AI/media providers without explicit authorization.
- Preserve immutable script history and require human approval of each new script version.
- Require explicit user authorization before any social publication.
- Review and merge changes through pull requests; do not merge or deploy without explicit approval.

See the roadmap, architecture, and Supabase setup documents for details.
