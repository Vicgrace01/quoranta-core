type ProcurementAction = "search" | "evaluate";

const MAX_BODY_BYTES = 12 * 1024;
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT_PER_CLIENT = 8;
const rateBuckets = new Map<string, { startedAt: number; count: number }>();

function json(status: number, value: unknown): Response {
  return Response.json(value, {
    status,
    headers: {
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

function procurementBaseUrl(): string | null {
  const configured = process.env.PROCUREMENT_API_URL?.trim();
  if (!configured) return null;
  const withProtocol = configured.includes("://") ? configured : `http://${configured}`;
  try {
    const parsed = new URL(withProtocol);
    if (!["http:", "https:"].includes(parsed.protocol)) return null;
    return parsed.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

function clientKey(request: Request): string {
  // These headers are set by the hosting reverse proxy; browser JavaScript
  // cannot set x-forwarded-for directly.
  return (
    request.headers.get("x-real-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown"
  );
}

function rateLimited(key: string): boolean {
  const now = Date.now();
  const previous = rateBuckets.get(key);
  if (!previous || now - previous.startedAt >= RATE_WINDOW_MS) {
    rateBuckets.set(key, { startedAt: now, count: 1 });
  } else {
    previous.count += 1;
    if (previous.count > RATE_LIMIT_PER_CLIENT) return true;
  }

  if (rateBuckets.size > 2_000) {
    for (const [ip, bucket] of rateBuckets) {
      if (now - bucket.startedAt >= RATE_WINDOW_MS) rateBuckets.delete(ip);
    }
  }
  return false;
}

export async function proxyProcurementRequest(
  request: Request,
  action: ProcurementAction,
): Promise<Response> {
  if (request.method !== "POST") {
    return json(405, { error: "Method not allowed." });
  }

  const origin = request.headers.get("origin");
  const forwardedHost = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (origin && forwardedHost) {
    try {
      if (new URL(origin).host !== forwardedHost.split(",")[0].trim()) {
        return json(403, { error: "Cross-origin procurement requests are not allowed." });
      }
    } catch {
      return json(403, { error: "Invalid request origin." });
    }
  }

  if (rateLimited(clientKey(request))) {
    return json(429, { error: "Procurement request limit reached. Try again shortly." });
  }

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return json(413, { error: "Request body is too large." });
  }

  let bodyText: string;
  try {
    bodyText = await request.text();
  } catch {
    return json(400, { error: "Could not read request body." });
  }
  if (Buffer.byteLength(bodyText, "utf8") > MAX_BODY_BYTES) {
    return json(413, { error: "Request body is too large." });
  }

  try {
    const parsed = JSON.parse(bodyText);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return json(400, { error: "Request body must be a JSON object." });
    }
  } catch {
    return json(400, { error: "Request body must be valid JSON." });
  }

  const baseUrl = procurementBaseUrl();
  const bearerToken = process.env.PROCUREMENT_API_BEARER_TOKEN?.trim();
  if (!baseUrl || !bearerToken || bearerToken.length < 32) {
    return json(503, { error: "Procurement service is not configured." });
  }

  try {
    const upstream = await fetch(`${baseUrl}/v1/procurement/${action}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${bearerToken}`,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: bodyText,
      signal: AbortSignal.timeout(90_000),
    });

    const responseBody = await upstream.text();
    return new Response(responseBody, {
      status: upstream.status,
      headers: {
        "content-type": upstream.headers.get("content-type") ?? "application/json; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    console.error(
      `[quoranta-web] Procurement ${action} proxy failed:`,
      error instanceof Error ? error.message : "unknown error",
    );
    return json(502, { error: "The procurement service could not be reached." });
  }
}
