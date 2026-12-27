# FVDC audiovisual pipeline — local narration audio milestone

## Scope delivered by this milestone

The Worker can synthesize a real WAV narration file locally after the latest script version has been explicitly approved.

- The voice stage extracts lines labelled `Narración:`, `Voz en off:`, or `Locución:`; if none exist, it uses the cleaned script text.
- eSpeak-NG runs locally in the Worker through its WebAssembly distribution. It does not call a paid speech API or send script text to an external media provider.
- The Worker validates the WAV container, sample rate, duration, and maximum file size before persistence.
- Audio bytes and metadata are stored in `workflow_voice_outputs`, linked to the exact voice task, workflow run, owner, and approved script version.
- Retries reuse the already-persisted audio for the same task and reject a source-version mismatch.
- The authenticated API exposes `GET /workflow-runs/{runId}/voice`; Supabase RLS restricts reads to the owning user. The response includes base64 WAV data for client playback or saving.
- The Worker remains disabled by default. The new database migration is source-only and is applied only in disposable CI.

## Voice quality and limits

The initial local voice uses eSpeak-NG's Spanish voice. It is a compact, synthetic/formant voice: understandable and fully local, but less natural than neural voice services. Narration is limited to 20,000 characters and WAV output to 8 MiB per task. This implementation favors zero per-request provider cost and predictable execution over studio-quality voice.

The eSpeak-NG dependency is distributed under GPL-3.0-or-later. Its license must be included in any Worker distribution that conveys the dependency.

## Scene image generation milestone

The visuals stage now has a real image-generation implementation in source:

- It reads only the latest explicitly approved script and derives up to eight scene prompts.
- The Worker uses the OpenAI Images API only behind `FVDC_IMAGE_GENERATION_ENABLED=true`; the flag defaults to false.
- PNG images are uploaded to the private `fvdc-visuals` Supabase Storage bucket. The Worker uses a server-only Storage credential; it is never shipped to Android.
- Scene metadata is stored in `workflow_visual_outputs`, linked to owner, run, task, scene number, and exact script version. A database RPC checks the live task lease and latest approval before saving each scene.
- Retries reuse saved scene outputs for the same task/version. A stale or rejected script cannot authorize image persistence.
- The authenticated API lists owner-scoped metadata and proxies private image bytes using the user's bearer token and Storage RLS. Android displays each returned scene image.
- The migration is source-only and is exercised in disposable PostgreSQL CI. It has not been applied to live Supabase; the Worker, API deployment, and image provider remain unconfigured and inactive.

Image generation is a paid external operation. Source code presence is not activation: no provider request is made unless the Worker is enabled, `FVDC_IMAGE_GENERATION_ENABLED=true`, and the required provider and private Storage credentials are provisioned separately.

## Remaining audiovisual work

- Scene image generation is implemented in source and Android can display the private PNGs; live use remains disabled until separately authorized and configured.
- The assembly stage now combines the WAV narration with the private scene PNGs, creates scene-heading subtitles synchronized across the audio duration, and renders an MP4 using FFmpeg (H.264/AAC, 1280×720, 30 fps).
- The MP4 is stored in the private `fvdc-videos` bucket with owner/run/task/source-script metadata and a deterministic content version. The database RPC rechecks the active assembly lease and latest approved script version before persisting metadata.
- The authenticated API exposes `GET /workflow-runs/{runId}/video` for metadata and `GET /workflow-runs/{runId}/video/file` for private streaming. Android provides an in-app preview and a user-selected MP4 download.
- Video assembly remains disabled by default. It requires `FVDC_VIDEO_ASSEMBLY_ENABLED=true`, `SUPABASE_URL`, a server-only Storage key, and FFmpeg installed in the Worker runtime. This source change does not configure or activate any of these in production.
- The Android client exposes narration playback/download and authenticated scene-image previews.
- The `assembly` task remains unhandled and is not claimed as complete.

## Approval and operational boundaries

- Voice synthesis obtains the latest approved script through `fvdc_worker_get_approved_script` before generating audio.
- A revision or rejection cannot reuse an older approval: the database RPC checks the latest approval decision and latest immutable script version on every read.
- No production migrations, deployments, Worker activation, provider credentials, or publishing actions are enabled by this source change. Image-provider calls remain disabled unless the separate opt-in flag and server-side credentials are configured.
- The migration must be applied only in disposable CI until separate explicit production migration authorization is obtained.
