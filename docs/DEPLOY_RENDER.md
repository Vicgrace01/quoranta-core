# Quoranta deployment on Render

## Services

The root `render.yaml` defines:

- `quoranta-web`: Expo SDK 58 web application, hosted with the Expo Node HTTP adapter.
- `quoranta-procurement-api`: Firecrawl, Supabase evidence storage and semantic procurement memory.
- `quoranta-agent-runtime`: deployed in readiness-only mode. It returns healthy status but rejects agent execution until a verified public Solana deployment and dedicated signer files are configured.

All three services use Render's Free compute plan. Free services spin down after 15 minutes without traffic and typically take about a minute to wake. The web and agent services reach the procurement API through its public HTTPS URL because Free web services cannot receive private-network traffic. Procurement endpoints remain bearer-authenticated.

## Blueprint setup

1. Push the deployment changes to the repository's `main` branch.
2. In Render choose **New → Blueprint**.
3. Select `Vicgrace01/quoranta-core`, branch `main`, Blueprint path `render.yaml`.
4. Review the three services and two environment groups.
5. Enter the requested secret values when Render prompts for them.
6. Create the Blueprint and wait for the web and procurement services to become Live.
7. Check `https://<quoranta-web>.onrender.com/healthz` and `https://<quoranta-procurement-api>.onrender.com/healthz`.

Render generates `PROCUREMENT_API_BEARER_TOKEN` once in the shared environment group. It is used by the web gateway, procurement API and agent runtime. Do not replace it with a browser-visible `EXPO_PUBLIC_` variable.

## Values to enter

### `quoranta-shared` group

- `GEMINI_API_KEY`: create/copy from https://aistudio.google.com/app/apikey.
- `PROCUREMENT_API_BEARER_TOKEN`: generated automatically by Render; keep the generated value private.

### `quoranta-procurement-secrets` group

- `FIRECRAWL_API_KEY`: Firecrawl dashboard → API Keys.
- `SUPABASE_URL`: Supabase project → Settings / API (or Connect). The existing project reference is `rfyflrrbepmjnoxwowef`; copy the exact project URL from the dashboard.
- `SUPABASE_SECRET_KEY`: Supabase project → Settings / API Keys → Secret key (`sb_secret_...`). Do not use the publishable/anon key here.

### Public web configuration

The Blueprint sets the browser's Solana endpoint to `https://api.devnet.solana.com` and labels the environment `DEVNET`. Replace this with a dedicated RPC URL if available. The controller and Payment Channels programs must actually be deployed to the selected cluster before enabling any on-chain execution UI.

## Agent runtime: intentionally disabled

The agent runtime is deployed but starts in readiness-only mode (`AGENT_RUNTIME_ENABLED=false`). `/healthz` returns HTTP 200 and `/v1/agent/run` returns HTTP 503. This prevents a local Surfpool configuration or an unverified mint/program address from being used in production.

Before enabling it:

1. Deploy and verify the Quoranta controller and the required Payment Channels program on the chosen public cluster.
2. Create a treasury and verify its mint, token program, owner and treasury ID on that same cluster.
3. Create dedicated delegated-agent and fee-payer keypairs. Do not use the owner's personal wallet or any mainnet key.
4. In the `quoranta-agent-runtime` service, add these Environment variables:
   - `SOLANA_RPC_URL`
   - `QUORANTA_TREASURY_OWNER_PUBLIC_KEY`
   - `QUORANTA_TREASURY_ID` (exactly 64 hex characters)
   - `QUORANTA_MINT`
   - `QUORANTA_MAX_AUTONOMOUS_DEPOSIT_BASE_UNITS`
   - `QUORANTA_VENDOR_DIRECTORY_JSON` (JSON array of owner-approved vendor payee addresses/domains)
   - `QUORANTA_AGENT_KEYPAIR_PATH=/etc/secrets/quoranta-agent-keypair.json`
   - `QUORANTA_FEE_PAYER_KEYPAIR_PATH=/etc/secrets/quoranta-fee-payer-keypair.json`
5. Add two Secret Files in Render:
   - `quoranta-agent-keypair.json`
   - `quoranta-fee-payer-keypair.json`
   Paste only dedicated devnet keypair JSON contents. Never commit them or share them in chat.
6. Upgrade the agent service to Starter, attach a persistent disk at `/var/data`, and set `AGENT_AUDIT_PATH=/var/data/quoranta-agent-audit.jsonl`.
7. Set `AGENT_RUNTIME_ENABLED=true` and redeploy. Verify `/healthz`, authenticated 401 behavior, an authority read, and a safe test transaction before allowing purchases.

The Agent service uses a separate generated `AGENT_API_BEARER_TOKEN`. Do not expose it in Expo/browser variables.

## Procurement gateway and browser secret handling

The Expo web app exposes same-origin routes:

- `POST /api/procurement/search`
- `POST /api/procurement/evaluate`

These routes forward requests to the procurement API's public HTTPS URL, configured server-side through PROCUREMENT_API_URL and attach the server-side bearer token. The browser never receives `PROCUREMENT_API_BEARER_TOKEN`. The gateway includes an origin check, request-size limit and per-client in-memory rate limit.

Native builds should set `EXPO_PUBLIC_QUORANTA_WEB_URL` to the deployed Quoranta web URL and then be rebuilt. Do not put any bearer/API secret in an `EXPO_PUBLIC_` variable.

## Cost and persistence

All three services are configured as Free ($0 compute). Free services share 750 instance hours per workspace per calendar month. They sleep after 15 minutes of inactivity, can take about a minute to wake, and have ephemeral storage with no persistent disks. Do not enable autonomous execution on the Free agent service: its audit file is not persistent. Keep durable procurement evidence in Supabase.

The procurement cache uses Supabase for durable cross-instance evidence/cache storage. Render's local filesystem is not relied on for durable procurement evidence.

## Deployment verification

- Web: `GET /healthz` returns `service: quoranta-web`.
- Procurement: `GET /healthz` returns `service: quoranta-procurement-api`, `firecrawlConfigured: true`, `supabaseConfigured: true`.
- Procurement authentication: direct POST without bearer returns 401. The web proxy should successfully forward a valid search/evaluate request.
- Agent runtime: before public-cluster setup, `GET /healthz` reports `executionEnabled: false` and `POST /v1/agent/run` returns 503 by design.
- Do not claim the autonomous purchase lifecycle is publicly operational until a real public-cluster end-to-end test has passed.
