# Roadmap

This roadmap is a set of engineering gates, not a promise that an item is already complete.

## P0 — Reproducible foundation

- [x] Replace stale bootstrap status with the current implementation snapshot.
- [x] Align root commands with the tracked workspace.
- [x] Add repeatable CI quality gates.
- [ ] Prove a clean clone can install, test and build without machine-specific state.
- [ ] Pin the Payment Channels source revision and build artifact.

## P1 — Protocol assurance

- [ ] Run the complete controller CPI integration suite against the pinned Payment Channels artifact.
- [ ] Add adversarial tests for policy changes, account substitution, voucher replay/expiry and settlement edge cases.
- [ ] Document account constraints, authority transitions and recovery behavior.
- [ ] Obtain independent review of the controller and settlement flow.

## P2 — End-to-end procurement

- [ ] Record a fresh authenticated Firecrawl → evidence store → semantic retrieval → agent workflow.
- [ ] Record a complete synthetic local procurement and settlement trace with transaction signatures and fixture identities.
- [ ] Add durable audit correlation across agent run, evidence, prepared payment and channel lifecycle.
- [ ] Test retry, timeout, duplicate request and partial-failure behavior across services.

## P3 — Product and operations

- [ ] Complete owner, agent and vendor workflows in the mobile client.
- [ ] Add operational dashboards, structured logs, alerting and incident procedures.
- [ ] Add deployment infrastructure and secret rotation before any production pilot.
- [ ] Complete mobile release signing and distribution.

## Release policy

No mainnet or production claim should be made until protocol integration, independent security review, deployment controls and operational recovery have been completed and evidenced.
