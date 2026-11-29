# Implementation status

**Snapshot:** 29 November 2026
**Maturity:** working prototype with a verified Solana Devnet controller deployment; not a production or mainnet release.

## Public Devnet deployment

| Field | Verified value |
| --- | --- |
| Cluster | Solana Devnet |
| Controller | `FDzTkSUmjAkAnwxXJZ6kTfkE2mrDHdHZjPao9Q7aargK` |
| Executable account | Yes |
| Program binary | 311,240 bytes |
| Upgrade authority | `5GUr9uTwi5SWsxq8EDHX5nJgexdPna3omuo8jHXm3oV4` |
| Deployment signature | `whR8PpGPZk1EcLNFcBHAP6LZcxmQZPR3DXG7kTBtS5YWs87gwghjZLSD83NVZqM9q4oviUvQvkZCefnHpNnQEko` |

The executable account and upgrade authority were checked with `solana program show`. This confirms controller deployment, not a successful public-cluster procurement-to-vendor settlement. Full Payment Channels CPI and external end-to-end validation remain release gates.

This page distinguishes code that exists from checks that have actually been run. A feature being present in the repository does not imply that its full external integration has passed.

## Implemented

| Area | Current implementation |
| --- | --- |
| Solana controller | Anchor controller with treasury initialization, agent policy, vendor approval/status controls, treasury pause, channel-opening integration and owner recovery/close request |
| Agent runtime | Gemini tool orchestration for supplier search, evidence evaluation, authority inspection, payment preparation and execution |
| Execution safeguards | Approved-vendor restriction, on-chain authority re-checks, bounded amounts, execution sequencing and authenticated HTTP service |
| Procurement intelligence | Firecrawl search/scrape, structured and deterministic evidence extraction, source quotes and bearer-protected API |
| Evidence store | Private Supabase Storage artifacts, SHA-256 content identity, durable procurement evidence and pgvector retrieval |
| SDK | TypeScript agent/vendor client and signed voucher helpers |
| Mobile | Expo / React Native owner, agent and vendor surfaces |
| Local test harness | Surfpool-based synthetic Token-2022 payment lifecycle |

## Last recorded verification

The last recorded local checkpoint reported:

- 24 procurement API tests passed.
- 6 semantic-memory tests passed.
- 28 agent-runtime tests passed.
- 7 SDK tests passed.
- 2 Rust controller library unit tests passed.
- Mobile TypeScript check and Expo lint passed.
- `git diff --check` passed.

These counts total 65 Node.js tests and 2 Rust unit tests. They are historical checkpoint results, not a claim that GitHub Actions has already completed successfully on the current commit. Re-run `pnpm test`, `pnpm lint` and `pnpm typecheck` to verify a checkout.

## Explicitly incomplete or gated

1. **Full CPI integration:** `programs/quoranta-controller/tests/test_payment_channels_cpi.rs` requires the Payment Channels shared object through `PAYMENT_CHANNELS_SO`. The current checkout does not claim a fresh full CPI integration pass.
2. **Live end-to-end procurement after auth hardening:** authenticated cache retrieval was verified, but a fresh complete Firecrawl-to-agent-to-settlement run after the final auth changes is not recorded.
3. **Production operations:** no mainnet deployment, independent security audit, formal verification, production monitoring, incident response exercise or commercial procurement is claimed.
4. **Mobile distribution:** the Expo application is a development client, not a signed and store-released application.
5. **External protocol dependency:** the Payment Channels program and its deployment/build artifacts must be pinned and reproducible for an end-to-end on-chain release.

## Local synthetic lifecycle

The recorded Surfpool example used a synthetic Token-2022 mint:

| Event | Amount |
| --- | ---: |
| Initial treasury | 100 tokens |
| Collateral placed in channel | 10 tokens |
| Vendor settlement | 6 tokens |
| Unused collateral returned | 4 tokens |
| Final treasury | 94 tokens |

This is an isolated local development scenario. It is not a real transaction, mainnet deployment or evidence of production readiness.

## Release gates

- [ ] Reproducible dependency and program builds from a clean checkout.
- [ ] Full CPI integration test with a pinned Payment Channels artifact.
- [ ] Fresh authenticated procurement-to-settlement end-to-end test.
- [ ] Independent security review and documented remediation.
- [ ] Mainnet deployment and operational controls, only after review.
- [ ] Signed mobile build and distribution process.
- [ ] CI workflow passing on the release commit.
