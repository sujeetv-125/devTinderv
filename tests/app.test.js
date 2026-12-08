const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const express = require("express");
const { createApp } = require("../src/app");
const { createAuthRateLimiter } = require("../src/middleware/security");

async function withServer(app, run) {
  const server = app.listen(0);
  await once(server, "listening");
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
}

test("health endpoint returns service status and security headers", async () => {
  await withServer(createApp(), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: "ok", service: "devbridge-api" });
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("x-frame-options"), "DENY");
    assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  });
});

test("unknown routes return a consistent JSON 404 response", async () => {
  await withServer(createApp(), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/not-a-real-route`);
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { message: "Route not found." });
  });
});

test("allowed frontend origin receives credentialed CORS preflight", async () => {
  const previous = process.env.FRONTEND_ORIGINS;
  process.env.FRONTEND_ORIGINS = "https://app.example.com";
  const app = createApp();
  if (previous === undefined) delete process.env.FRONTEND_ORIGINS;
  else process.env.FRONTEND_ORIGINS = previous;

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/profile/edit`, {
      method: "OPTIONS",
      headers: {
        Origin: "https://app.example.com",
        "Access-Control-Request-Method": "PATCH",
        "Access-Control-Request-Headers": "content-type",
      },
    });
    assert.equal(response.status, 204);
    assert.equal(response.headers.get("access-control-allow-origin"), "https://app.example.com");
    assert.equal(response.headers.get("access-control-allow-credentials"), "true");
  });
});

test("unlisted browser origins cannot perform state-changing requests", async () => {
  const previous = process.env.FRONTEND_ORIGINS;
  process.env.FRONTEND_ORIGINS = "https://app.example.com";
  const app = createApp();
  if (previous === undefined) delete process.env.FRONTEND_ORIGINS;
  else process.env.FRONTEND_ORIGINS = previous;

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/logout`, {
      method: "POST",
      headers: { Origin: "https://attacker.example" },
    });
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { message: "Origin is not allowed." });
  });
});

test("authentication rate limiter blocks attempts after the configured maximum", async () => {
  const testApp = express();
  testApp.post("/login", createAuthRateLimiter({ windowMs: 60_000, max: 10 }), (_req, res) => {
    res.status(204).end();
  });

  await withServer(testApp, async (baseUrl) => {
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      const response = await fetch(`${baseUrl}/login`, { method: "POST" });
      assert.equal(response.status, 204);
    }

    const blocked = await fetch(`${baseUrl}/login`, { method: "POST" });
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get("retry-after")) > 0);
  });
});
