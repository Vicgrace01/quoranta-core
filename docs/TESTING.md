# Testing and verification

## Standard commands

Run from the repository root with Node.js 24+, pnpm 12.3.4 and Rust 1.89+:

```bash
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

The root commands map to tracked projects and tests:

| Command | What it runs |
| --- | --- |
| `pnpm lint` | Expo lint for `@quoranta/mobile` |
| `pnpm typecheck` | Mobile TypeScript and root Quoranta TypeScript project |
| `pnpm procurement:test` | Procurement HTTP API tests |
| `node --test tools/procurement-api/semantic-memory.test.mjs` | Semantic-memory tests |
| `pnpm agent:test` | Agent, tool-handler and HTTP tests |
| `pnpm quoranta:agent-sdk:test` | SDK/voucher tests |
| `cargo test -p quoranta-controller --lib` | Rust controller library unit tests |
| `pnpm build` | Expo Android bundle export |

`pnpm test` runs all five test groups in sequence. The Rust CPI integration test is intentionally not folded into this default command because it requires an externally built Payment Channels shared object.

## Continuous integration

GitHub Actions installs the locked pnpm dependencies, runs lint and type checks, exports the mobile bundle and executes the Node.js and Rust unit suites on pushes and pull requests to `main`.

A workflow definition is not evidence of a successful run. Check the Actions tab for the result associated with the commit being reviewed.

## On-chain integration test

The Payment Channels CPI test requires a compatible shared object. Provide its path through `PAYMENT_CHANNELS_SO` in the test environment after building or obtaining the pinned dependency artifact. Do not replace a missing CPI dependency with a mocked passing result and do not describe the unit suite as a full integration pass.

## External-service tests

Live Firecrawl, Gemini and Supabase checks require valid credentials and should use isolated test resources. Never commit those credentials or test wallet files. Synthetic local Surfpool tests must be labelled as local and must not be presented as real purchases or mainnet transactions.

## Reporting results

When reporting validation, include exact commands and commit SHA, pass/fail counts for each suite, whether external services were live/mocked/synthetic, whether the CPI artifact was available, and any skipped or blocked tests. Do not add historical test counts to a release report without stating their date and whether they were re-run.
