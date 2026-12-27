# FVDC Android client

## Scope

The Android client is a native Kotlin and Jetpack Compose application. It consumes the existing FVDC API and Supabase Auth; it does not connect to PostgreSQL directly and does not contain privileged credentials.

## Current capabilities

- Supabase email/password sign-in and sign-out through the Auth HTTP API.
- Encrypted access and refresh token storage using Android Keystore and AES-GCM.
- Project listing and creation through the authenticated FVDC API.
- Workflow run listing and creation using the existing workflow API.
- Authenticated narration retrieval, in-app WAV playback, and user-selected WAV download after narration is generated.
- Human approval submission for script, final video, and publication content versions.
- Publication approval requires an explicit destination. Recording an approval does not publish content.

The client does not generate media, execute production agents, or publish to social platforms.

## Build configuration

Provide these Gradle properties or environment variables at build time:

| Name | Purpose |
| --- | --- |
| `FVDC_API_BASE_URL` | Public HTTPS base URL of the deployed FVDC API, without a trailing slash |
| `SUPABASE_URL` | Dedicated FVDC Supabase project URL |
| `SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key; never use a service-role or secret key |

For local development, place properties in the user's Gradle configuration or an untracked local Gradle properties file. Do not commit credentials or local configuration.

GitHub Actions configures `https://opcotqfcycuhdhtcrhar.supabase.co/functions/v1/fvdc-api` as the FVDC API base URL and reads `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` from repository Actions secrets. Both secrets must exist and belong to the FVDC Supabase project `https://opcotqfcycuhdhtcrhar.supabase.co`. The workflow checks that the URL matches the expected project and that all three values are present before running Gradle; it never prints secret values.

The API is implemented as the `fvdc-api` Supabase Edge Function. It validates each protected request against Supabase Auth and forwards the user's JWT to owner-scoped PostgREST/RPC operations. The function's gateway JWT check is disabled because the handler performs its own Auth validation; every non-health route still requires a valid bearer token.

The application intentionally refuses to call the API over cleartext HTTP. If the three values are not configured, sign-in remains disabled.

## Build and test

From the repository root, with JDK 17, Android SDK, and Gradle 8.11.1 installed:

```sh
cd android
gradle --no-daemon :app:testDebugUnitTest :app:assembleDebug
```

The debug APK is generated at:

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

GitHub Actions runs the same unit-test and configured debug-APK tasks for changes to the Android module and uploads the APK as a workflow artifact.

## Security notes

- The app only uses the Supabase publishable key.
- Access and refresh tokens are encrypted with an Android Keystore AES-GCM key.
- Network cleartext traffic is disabled in the manifest.
- User-scoped authorization remains enforced by the FVDC API and Supabase RLS.
- Live Supabase migrations and production API hosting are separate tasks and are not performed by this Android build.
- Production signing, Play Store distribution, push notifications, and offline synchronization are not part of this initial client stage.

## API contract

The client currently consumes:

- `GET /projects`
- `POST /projects`
- `GET /workflows`
- `POST /workflows`
- `GET /workflow-runs/:id/voice` (returns the owner's generated WAV audio as base64)
- `POST /workflow-runs/:id/approvals`

The client assumes the API returns the existing `{ data: ... }` response envelope.
