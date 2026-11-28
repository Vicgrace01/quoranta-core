import test from "node:test";
import assert from "node:assert/strict";

import { createAgentHttpServer } from "./http.mjs";

async function withServer(options, callback) {
  const server = createAgentHttpServer(options);

  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));

  const base = `http://127.0.0.1:${server.address().port}`;

  try {
    await callback(base);
  } finally {
    server.closeAllConnections?.();
    await new Promise(resolve => server.close(resolve));
  }
}

test("agent endpoint requires bearer authentication", async () => {
  let called = false;

  await withServer({
    agent: {
      run: async () => {
        called = true;
        return { status: "completed" };
      }
    },
    bearerToken: "test-token-with-at-least-thirty-two-characters",
    maxSpendBaseUnits: "1000"
  }, async base => {
    const response = await fetch(`${base}/v1/agent/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        task: "Research GPU providers.",
        maxSpendBaseUnits: "500"
      })
    });

    assert.equal(response.status, 401);
    assert.equal(called, false);
  });
});

test("agent endpoint requires an explicit task budget below server maximum", async () => {
  let received;

  await withServer({
    agent: {
      run: async args => {
        received = args;
        return { status: "completed" };
      }
    },
    bearerToken: "test-token-with-at-least-thirty-two-characters",
    maxSpendBaseUnits: "1000"
  }, async base => {
    const headers = {
      Authorization: "Bearer test-token-with-at-least-thirty-two-characters",
      "Content-Type": "application/json"
    };

    const missing = await fetch(`${base}/v1/agent/run`, {
      method: "POST",
      headers,
      body: JSON.stringify({ task: "Research GPU providers." })
    });

    assert.equal(missing.status, 400);

    const excessive = await fetch(`${base}/v1/agent/run`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        task: "Research GPU providers.",
        maxSpendBaseUnits: "1001"
      })
    });

    assert.equal(excessive.status, 403);

    const accepted = await fetch(`${base}/v1/agent/run`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        task: "Research GPU providers.",
        maxSpendBaseUnits: "500"
      })
    });

    assert.equal(accepted.status, 200);
    assert.equal(received.maxSpendBaseUnits, "500");
    assert.equal(received.task, "Research GPU providers.");
    assert.ok(received.runId);
  });
});

test("health endpoint does not reveal agent configuration", async () => {
  await withServer({
    agent: { run: async () => ({ status: "completed" }) },
    bearerToken: "test-token-with-at-least-thirty-two-characters",
    maxSpendBaseUnits: "1000"
  }, async base => {
    const response = await fetch(`${base}/healthz`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.status, "ok");
    assert.equal(JSON.stringify(body).includes("test-token"), false);
  });
});
