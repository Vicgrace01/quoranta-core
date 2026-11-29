# Contributing

Contributions should preserve Quoranta's central boundary: model output and supplier evidence are untrusted; treasury authority is enforced independently.

## Before changing code

1. Read [Architecture](docs/ARCHITECTURE.md), [Status](docs/STATUS.md) and [Security](SECURITY.md).
2. Check whether the change affects an on-chain invariant, payment authorization, evidence integrity or secret boundary.
3. Keep pull requests focused and describe any assumptions about external protocol versions.

## Local checks

```bash
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
```

Run `pnpm build` when changing the mobile application. On-chain integration changes must also run the CPI suite against the required Payment Channels artifact; the default Rust unit tests are not a substitute.

## Pull request expectations

Include the problem being solved, implementation summary, exact tests run, migration/configuration impact, security and failure-mode considerations, and screenshots or a short recording for interface changes.

Do not claim an integration test passed if it was skipped, mocked or blocked by a missing dependency. Do not commit local environment files, credentials, wallet keypairs, generated build output or unrelated editor state.

Prefer small, reviewable commits. For changes to financial authorization, include tests for both permitted and rejected paths.
