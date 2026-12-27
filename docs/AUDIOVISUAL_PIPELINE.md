# FVDC audiovisual pipeline — preparation milestone

## Scope delivered by this milestone

The Worker can prepare narration and visual-scene plans after the latest script version has been explicitly approved.

- The voice stage creates narration segments and escaped SSML from lines labelled `Narración:`, `Voz en off:`, or `Locución:`. If no labelled lines exist, it falls back to the script text.
- The visuals stage creates a scene list and visual prompts from `ESCENA N:` or `SCENE N:` sections. If no scene headings exist, it creates one scene from the full script.
- Both outputs record the exact approved script version used.
- The Worker obtains script content only through `fvdc_worker_get_approved_script`, which rejects missing, rejected, stale, or non-latest approvals.
- These handlers are deterministic and do not call paid AI or media providers.

## Explicit limitations

This milestone prepares production instructions; it does **not** synthesize an audio file, generate image files, animate scenes, render a video, or create a download. The output flags `audioGenerated: false` and `imagesGenerated: false` are intentional and must not be interpreted as completed media.

The `assembly` task remains unhandled. It is therefore not claimed or marked complete. Video rendering and durable media storage require a separately reviewed design for free/local tools, storage limits, runtime support, and Android download behavior.

## Approval and operational boundaries

- The voice and visuals tasks can run only after the latest script approval gate resumes the workflow.
- A revision or rejection cannot reuse an older approval: the database RPC checks the latest approval decision and latest immutable script version on every read.
- The Worker remains disabled by default.
- No provider credentials, external media API calls, production migrations, deployments, or publishing actions are enabled by this source change.
- The new migration must be applied only in disposable CI until a separate production migration authorization is obtained.
