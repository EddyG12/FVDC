# FVDC API

Initial backend foundation. The service currently exposes only `GET /health`. It does not connect to a database, AI provider, media provider, storage service, or external API.

## Requirements

- Node.js 20 or newer
- npm

## Local development

From this directory:

```bash
npm install
npm run dev
```

The API listens on `127.0.0.1:3000` by default. The default bind address is local-only; do not change it to a public interface until authentication, authorization, and deployment controls have been implemented and reviewed.

## Health check

```bash
curl http://127.0.0.1:3000/health
```

Expected response:

```json
{
  "status": "ok",
  "service": "fvdc-api"
}
```

## Configuration

- `HOST`: bind address (default: `127.0.0.1`)
- `PORT`: port from 1 to 65535 (default: `3000`; port 0 is used only by the HTTP integration test)
- `LOG_LEVEL`: reserved for future logger configuration (default: `info`)

No secrets or external-service credentials are required.

## Checks

```bash
npm test
npm run typecheck
npm run build
```

The test suite includes an HTTP integration test that starts Fastify on a real loopback TCP socket using an ephemeral port and calls `GET /health` over HTTP.

## Dependency installation status

A committed npm lockfile is not present yet. Until it can be generated with access to the npm registry and reviewed, CI uses `npm install`; this is not yet a fully reproducible dependency installation. Do not replace it with `npm ci` until `package-lock.json` has been generated and committed.
