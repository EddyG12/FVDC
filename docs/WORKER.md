# FVDC — Persistent Worker

## Delivered in Worker foundation

The Worker is a separate Node.js process under `services/worker`. It uses a direct PostgreSQL connection and a dedicated database role. The optional image-upload adapter uses a separate server-side Supabase Storage service-role credential only when image generation is explicitly enabled; neither credential is exposed to Android or the public API.

Implemented lifecycle operations:

- Atomic task claim with `FOR UPDATE SKIP LOCKED`.
- Worker identity and per-claim lease token.
- Lease heartbeat and stale-token rejection.
- Completion and bounded retry/failure recording.
- Expired-lease recovery after process loss.
- Ordered task execution: a later position cannot be claimed while an earlier task is not completed.
- Script and final-video approval gates remain mandatory; publication approval never publishes content.

## AI usage policy layer

- Default routing configuration is OpenAI primary and Gemini fallback.
- There is no monthly spend cap and no automatic stop based on spend.
- Usage records include provider, model, operation, token counts, and estimated USD cost supplied by the provider adapter.
- Request keys make usage recording idempotent per task.
- Monthly alert thresholds default to USD 10, 25, and 50. Alerts are persisted once per owner/month/threshold and emitted to Worker operational logs.
- Configure `FVDC_AI_PRIMARY_PROVIDER`, `FVDC_AI_FALLBACK_PROVIDER`, and `FVDC_AI_SPEND_ALERT_THRESHOLDS_USD`.
- The script handler and OpenAI/Gemini adapters are implemented in feature branch PR #28. They remain inactive until the worker is enabled and the database login, provider keys, model prices, and persistent hosting are provisioned.

## Runtime configuration

- `FVDC_WORKER_ENABLED=true`
- `FVDC_WORKER_DATABASE_URL`: direct PostgreSQL connection string for a dedicated login that is a member of `fvdc_worker`.
- `FVDC_WORKER_ID`: stable operational identifier (optional; generated if omitted).
- `FVDC_WORKER_POLL_INTERVAL_MS`: default 2000.
- `FVDC_WORKER_LEASE_SECONDS`: default 60; accepted range 15–3600.
- `FVDC_WORKER_CONCURRENCY`: default 2; accepted range 1–16.

Never commit database credentials, provider API keys, or Storage service credentials. Use the hosting environment's secret manager.

Image generation requires all of the following in addition to the normal Worker configuration:
- `FVDC_IMAGE_GENERATION_ENABLED=true` (default `false`; the only explicit activation switch).
- `OPENAI_API_KEY` for the OpenAI Images API.
- `SUPABASE_URL` for the FVDC project.
- `FVDC_STORAGE_SERVICE_ROLE_KEY` for private Storage uploads; keep this server-side and never expose it to Android or the API client.
- Optional `FVDC_OPENAI_IMAGE_MODEL` (default `gpt-image-1`).

Image generation is a paid external operation. Merely merging this source code does not enable it. Do not set the opt-in flag or provision credentials without separate explicit authorization. The private bucket is `fvdc-visuals`, capped at 5 MiB per PNG and eight scenes per workflow task.

## Safety boundaries

- No migration in this change is applied to the live FVDC Supabase project.
- No Worker database credential or provider key is created or configured.
- No hosting provider is provisioned.
- Script generation code is present in PR #28; it has not been deployed or activated in production.
- The voice handler synthesizes a WAV narration locally from the latest explicitly approved script and persists it with version and lease checks.
- The visuals handler generates one PNG image per planned scene only when the explicit image-generation opt-in, OpenAI image credentials, Supabase URL, and Storage service credential are all present.
- Scene outputs are private Storage objects with owner/run/task/scene metadata. The database persistence RPC rechecks the current approved script version and active task lease for every scene.
- Image generation is disabled by default. Without the complete opt-in configuration, the visuals task is not claimed and later ordered stages remain blocked.
- The assembly handler is implemented in source and remains disabled unless `FVDC_VIDEO_ASSEMBLY_ENABLED=true`, `SUPABASE_URL`, and the server-only Storage credential are configured.
- The assembly handler reads only the latest approved script version, matching WAV narration and private scene PNGs, renders an MP4 with FFmpeg, and stores metadata through a lease- and approval-checked RPC.
- FFmpeg must be installed in the Worker runtime and include `libx264`, AAC encoding, and the subtitles filter. `FVDC_FFMPEG_PATH` can select a non-default executable path.
- Final MP4s are stored in the private `fvdc-videos` bucket (100 MiB maximum, 15 minutes maximum). The API streams the object only through authenticated owner-scoped access.
- Assembly does not publish content. A separate human approval of the exact `content_version` remains mandatory.
- Local voice synthesis does not call a paid speech provider. Image generation uses the paid OpenAI Images API only when explicitly enabled; no image requests are made by default.
- Approval gates remain mandatory and publication does not execute.

## Local checks

From `services/worker`:

```sh
npm install
npm run typecheck
npm test
npm run build
```


## Script generation providers

The script handler is registered only when the worker is explicitly enabled, a dedicated database URL is configured, both provider API keys are present, and all four token-price settings are positive. Without that complete configuration, no task handler is registered and no workflow task is claimed.

Required worker environment:
- `FVDC_WORKER_ENABLED=true`
- `FVDC_WORKER_DATABASE_URL` (dedicated login granted membership in `fvdc_worker`)
- `OPENAI_API_KEY`
- `GEMINI_API_KEY`
- `FVDC_OPENAI_INPUT_USD_PER_MILLION`
- `FVDC_OPENAI_OUTPUT_USD_PER_MILLION`
- `FVDC_GEMINI_INPUT_USD_PER_MILLION`
- `FVDC_GEMINI_OUTPUT_USD_PER_MILLION`

Optional model settings:
- `FVDC_OPENAI_MODEL` (default `gpt-6-luna`)
- `FVDC_GEMINI_MODEL` (default `gemini-3.8-flash`)

Token prices must be set from the provider's current pricing for the selected model. The worker does not assume pricing and will not register the generation handler when any rate is missing or zero. Provider keys belong only in the worker's secret manager, never in Android, the API, Git history, or logs.

A generated script is persisted with a content hash and usage record in one database transaction. A worker retry reuses an already persisted script rather than issuing another provider request. The script output is readable only by its owning authenticated user. The approval trigger resumes the workflow only after an explicit approval; rejection marks the run failed and cancels pending tasks.
