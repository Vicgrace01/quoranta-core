import { createServer } from "node:http";
import { existsSync, createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const { createRequestHandler } = require("expo-server/adapter/http");

const buildDirectory = path.resolve(process.cwd(), "apps/mobile/dist/server");
const clientDirectory = path.resolve(process.cwd(), "apps/mobile/dist/client");

if (!existsSync(buildDirectory) || !existsSync(clientDirectory)) {
  throw new Error("Expo server/client export directories are missing.");
}

const expoHandler = createRequestHandler({
  build: buildDirectory,
  environment: process.env.NODE_ENV ?? "production",
});

const MIME_TYPES = {
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8",
};

async function serveClientAsset(request, response) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return false;
  }

  let pathname;

  try {
    pathname = decodeURIComponent(
      new URL(request.url ?? "/", "http://quoranta.local").pathname
    );
  } catch {
    return false;
  }

  const candidate = path.resolve(clientDirectory, `.${pathname}`);
  const relative = path.relative(clientDirectory, candidate);

  // Prevent paths from escaping the exported client directory.
  if (
    !relative ||
    relative.startsWith("..") ||
    path.isAbsolute(relative)
  ) {
    return false;
  }

  let details;

  try {
    details = await stat(candidate);
  } catch {
    return false;
  }

  if (!details.isFile()) {
    return false;
  }

  const extension = path.extname(candidate).toLowerCase();

  response.writeHead(200, {
    "content-type": MIME_TYPES[extension] ?? "application/octet-stream",
    "content-length": details.size,
    "x-content-type-options": "nosniff",
    "cache-control": pathname.startsWith("/_expo/static/")
      ? "public, max-age=31536000, immutable"
      : "public, max-age=3600",
  });

  if (request.method === "HEAD") {
    response.end();
    return true;
  }

  const stream = createReadStream(candidate);

  stream.on("error", (error) => {
    console.error("[quoranta-web] Static asset error:", error.message);
    if (!response.headersSent) {
      response.writeHead(500);
      response.end();
    } else {
      response.destroy(error);
    }
  });

  stream.pipe(response);
  return true;
}

const server = createServer(async (request, response) => {
  if (request.method === "GET" && request.url?.split("?")[0] === "/healthz") {
    const body = JSON.stringify({
      status: "ok",
      service: "quoranta-web",
      runtime: "expo-router-server",
      staticAssets: "enabled",
    });

    response.writeHead(200, {
      "content-type": "application/json; charset=utf-8",
      "content-length": Buffer.byteLength(body),
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });

    response.end(body);
    return;
  }

  try {
    // Serve the exported client bundles, images, fonts and other files first.
    if (await serveClientAsset(request, response)) {
      return;
    }

    // Delegate application pages and API routes to Expo Router.
    expoHandler(request, response, (error) => {
      console.error(
        "[quoranta-web] Request failed:",
        error?.message ?? "unknown error"
      );

      if (response.headersSent) {
        response.destroy(error instanceof Error ? error : undefined);
        return;
      }

      const body = JSON.stringify({
        error: "The application could not render this request.",
      });

      response.writeHead(500, {
        "content-type": "application/json; charset=utf-8",
        "content-length": Buffer.byteLength(body),
        "cache-control": "no-store",
      });

      response.end(body);
    });
  } catch (error) {
    console.error("[quoranta-web] Request handler error:", error);

    if (!response.headersSent) {
      response.writeHead(500);
      response.end("Internal server error");
    } else {
      response.destroy();
    }
  }
});

const port = Number(process.env.PORT || 10000);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be a valid TCP port.");
}

server.listen(port, "0.0.0.0", () => {
  console.log(`[quoranta-web] Listening on 0.0.0.0:${port}`);
  console.log("[quoranta-web] Expo client assets:", clientDirectory);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
