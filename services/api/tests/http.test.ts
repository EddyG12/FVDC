import assert from "node:assert/strict";
import test from "node:test";
import { startServer } from "../src/start.js";

test("server starts on a real HTTP socket and serves GET /health", async () => {
  const app = await startServer({
    host: "127.0.0.1",
    port: 0,
    logLevel: "info",
  });

  try {
    const address = app.server.address();
    assert.ok(address && typeof address !== "string");

    const response = await fetch(`http://127.0.0.1:${address.port}/health`);

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      status: "ok",
      service: "fvdc-api",
    });
  } finally {
    await app.close();
  }
});
