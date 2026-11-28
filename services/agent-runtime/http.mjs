import { createServer } from "node:http";
import { timingSafeEqual, randomUUID } from "node:crypto";

const MAX_BODY_BYTES = 12_000;

function json(res, status, value) {
  const body = JSON.stringify(value);

  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });

  res.end(body);
}

async function readJson(req) {
  const chunks = [];
  let length = 0;

  for await (const chunk of req) {
    length += chunk.length;

    if (length > MAX_BODY_BYTES) {
      const error = new Error("Request body too large.");
      error.statusCode = 413;
      throw error;
    }

    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    const error = new Error("Request body must be valid JSON.");
    error.statusCode = 400;
    throw error;
  }
}

function authorised(req, token) {
  const header = req.headers.authorization ?? "";

  if (!header.startsWith("Bearer ")) return false;

  const supplied = Buffer.from(header.slice(7));
  const expected = Buffer.from(token);

  return supplied.length === expected.length &&
    timingSafeEqual(supplied, expected);
}

export function createAgentHttpServer({
  agent,
  bearerToken,
  maxSpendBaseUnits,
  rateLimitMax = 5,
  clock = Date.now
}) {
  if (typeof bearerToken !== "string" || bearerToken.length < 32) {
    throw new Error("AGENT_API_BEARER_TOKEN must contain at least 32 characters.");
  }

  if (
    typeof maxSpendBaseUnits !== "string" ||
    !/^[1-9][0-9]*$/.test(maxSpendBaseUnits)
  ) {
    throw new Error("A positive server maximum deposit is required.");
  }

  const maxSpend = BigInt(maxSpendBaseUnits);
  const requests = new Map();

  return createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");

    if (req.method === "GET" && url.pathname === "/healthz") {
      json(res, 200, {
        status: "ok",
        service: "quoranta-agent-runtime"
      });
      return;
    }

    if (req.method !== "POST" || url.pathname !== "/v1/agent/run") {
      json(res, 404, { error: "Route not found." });
      return;
    }

    if (!authorised(req, bearerToken)) {
      json(res, 401, { error: "Authentication required." });
      return;
    }

    const ip = req.socket.remoteAddress ?? "unknown";
    const now = clock();
    const previous = requests.get(ip);

    if (!previous || now - previous.startedAt >= 60_000) {
      requests.set(ip, { startedAt: now, count: 1 });
    } else {
      previous.count += 1;
      if (previous.count > rateLimitMax) {
        json(res, 429, { error: "Agent request rate limit reached." });
        return;
      }
    }

    try {
      const body = await readJson(req);
      const task = typeof body?.task === "string" ? body.task.trim() : "";
      const requestedMax = body?.maxSpendBaseUnits;

      if (task.length < 5 || task.length > 4_000) {
        json(res, 400, {
          error: "Task must contain between 5 and 4,000 characters."
        });
        return;
      }

      if (
        typeof requestedMax !== "string" ||
        !/^[1-9][0-9]*$/.test(requestedMax)
      ) {
        json(res, 400, {
          error: "Supply an explicit positive maxSpendBaseUnits value."
        });
        return;
      }

      if (BigInt(requestedMax) > maxSpend) {
        json(res, 403, {
          error: "Requested spending ceiling exceeds the server-configured maximum.",
          serverMaximumBaseUnits: maxSpendBaseUnits
        });
        return;
      }

      const result = await agent.run({
        task,
        runId: randomUUID(),
        maxSpendBaseUnits: requestedMax
      });

      json(res, 200, result);
    } catch (error) {
      console.error(
        "[agent-runtime] Request failed:",
        error instanceof Error ? error.message : "unknown error"
      );

      json(res, error?.statusCode ?? 502, {
        error: error instanceof Error
          ? error.message
          : "Agent request failed."
      });
    }
  });
}
