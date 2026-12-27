# FVDC API

Initial backend foundation. This service currently exposes a health endpoint only; it does not connect to a database, AI provider, storage service, or external API.

## Requirements

- Node.js 20 or newer
- npm

## Local development

From this directory:

```bash
npm install
npm run dev
```

The API listens on `127.0.0.1:3000` by default.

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
- `PORT`: port from 1 to 65535 (default: `3000`)
- `LOG_LEVEL`: reserved for future logger configuration (default: `info`)

No secrets or external-service credentials are required.

## Checks

```bash
npm test
npm run typecheck
npm run build
```
