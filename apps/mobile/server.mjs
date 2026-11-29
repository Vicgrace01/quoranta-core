import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
const require = createRequire(import.meta.url);
const { createRequestHandler } = require("expo-server/adapter/http");

const buildDirectory = path.resolve(process.cwd(), "apps/mobile/dist/server");
const clientDirectory = path.resolve(process.cwd(), "apps/mobile/dist/client");

if (!existsSync(buildDirectory) || !existsSync(clientDirectory)) {
  throw new Error(
    "Expo web export is missing. Run the @quoranta/mobile web export build before starting the server."
  );
}

const expoHandler = createRequestHandler({
  build: buildDirectory,
  environment: process.env.NODE_ENV ?? "production",
});

const server = createServer((request, response) => {
  if (request.method === "GET" && request.url?.split("?")[0] === "/healthz") {
    const body = JSON.stringify({
      status: "ok",
      service: "quoranta-web",
      runtime: "expo-router-server",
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

  expoHandler(request, response, (error) => {
    console.error("[quoranta-web] Request failed:", error?.message ?? "unknown error");
    if (response.headersSent) {
      response.destroy(error instanceof Error ? error : undefined);
      return;
    }
    const body = JSON.stringify({ error: "The application could not render this request." });
    response.writeHead(500, {
      "content-type": "application/json; charset=utf-8",
      "content-length": Buffer.byteLength(body),
      "cache-control": "no-store",
    });
    response.end(body);
  });
});

const port = Number(process.env.PORT || 10000);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be a valid TCP port.");
}

server.listen(port, "0.0.0.0", () => {
  console.log(`[quoranta-web] Expo Router server listening on 0.0.0.0:${port}`);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
