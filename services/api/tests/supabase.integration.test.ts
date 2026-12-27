import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";

const userAToken = process.env.FVDC_SUPABASE_TEST_USER_A_TOKEN;
const userBToken = process.env.FVDC_SUPABASE_TEST_USER_B_TOKEN;
const integrationEnabled = Boolean(
  process.env.SUPABASE_URL?.trim() &&
  (process.env.SUPABASE_PUBLISHABLE_KEY?.trim() || process.env.SUPABASE_ANON_KEY?.trim()) &&
  userAToken?.trim() &&
  userBToken?.trim(),
);

test(
  "real Supabase RLS isolates projects between two users",
  { skip: !integrationEnabled ? "Set dedicated FVDC Supabase test credentials to run." : false },
  async () => {
    const app = buildApp(loadConfig());
    let projectId: string | undefined;

    try {
      const createResponse = await app.inject({
        method: "POST",
        url: "/projects",
        headers: { authorization: `Bearer ${userAToken}` },
        payload: { name: `RLS integration test ${Date.now()}` },
      });

      assert.equal(createResponse.statusCode, 201, createResponse.body);
      projectId = createResponse.json<{ data: { id: string } }>().data.id;
      assert.ok(projectId);

      const userARead = await app.inject({
        method: "GET",
        url: `/projects/${projectId}`,
        headers: { authorization: `Bearer ${userAToken}` },
      });
      assert.equal(userARead.statusCode, 200);

      const userBList = await app.inject({
        method: "GET",
        url: "/projects",
        headers: { authorization: `Bearer ${userBToken}` },
      });
      assert.equal(userBList.statusCode, 200);
      const userBProjects = userBList.json<{ data: Array<{ id: string }> }>().data;
      assert.equal(userBProjects.some((project) => project.id === projectId), false);

      for (const method of ["GET", "PATCH", "DELETE"] as const) {
        const result: Awaited<ReturnType<typeof app.inject>> = await app.inject({
          method,
          url: `/projects/${projectId}`,
          headers: { authorization: `Bearer ${userBToken}` },
          ...(method === "PATCH" ? { payload: { name: "Unauthorized update" } } : {}),
        });
        assert.equal(result.statusCode, 404, `Unexpected ${method} response: ${result.body}`);
      }
    } finally {
      if (projectId) {
        await app.inject({
          method: "DELETE",
          url: `/projects/${projectId}`,
          headers: { authorization: `Bearer ${userAToken}` },
        });
      }
      await app.close();
    }
  },
);
