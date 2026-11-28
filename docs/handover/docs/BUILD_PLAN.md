# Quoranta Core — Build Plan and Acceptance Gates

This plan assumes the product/architecture in `PROJECT_HANDOVER.md`. It deliberately prioritises proof of the payment mechanism before UI work.

## 1. Repository bootstrap order

1. Create repo root and pnpm workspace files.
2. Create Cargo workspace and Anchor program shell.
3. Add a minimal program ID / cluster config, with no secrets.
4. Add local validator script that can load the pinned Payment Channels program binary.
5. Build and test treasury PDA init.
6. Implement the smallest `open_agent_channel` CPI.
7. Add a reproducible CPI integration test.
8. Only after CPI passes, add remaining program instructions and SDK.

## 2. Proposed workspace scripts

Root `package.json` scripts (adapt to actual tools installed):

```json
{
  "scripts": {
    "dev:console": "pnpm --filter @quoranta/console dev",
    "dev:vendor": "pnpm --filter @quoranta/demo-vendor dev",
    "demo:agents": "pnpm --filter @quoranta/demo-agents demo",
    "lint": "pnpm -r lint",
    "typecheck": "pnpm -r typecheck",
    "test:ts": "pnpm -r test",
    "build": "pnpm -r build",
    "test:integration": "pnpm tsx tests/run-integration.ts"
  }
}
```

Rust / Anchor commands will depend on installed, pinned versions. A typical sequence is `anchor build`, `anchor test`, `cargo fmt --check`, and `cargo clippy --workspace --all-targets -- -D warnings`. Update scripts to match the selected toolchain; do not blindly assume a current command is valid.

## 3. Definition of done by gate

### Gate 0 — repo and upstream pinned

- Repo builds cleanly.
- Upstream Payment Channels commit SHA recorded.
- Program deployment/availability recorded for the chosen cluster.
- Correct mint / token program confirmed.

### Gate 1 — treasury PDA CPI

- Treasury init works.
- Treasury ATA is controlled by treasury PDA.
- Quoranta wrapper invokes upstream `open` with PDA as payer.
- Channel state is correct.
- Token transfer is real and atomic.

### Gate 2 — channel lifecycle

- Agent voucher accepted.
- Vendor closes cooperatively.
- Distribution pays vendor and refunds payer.
- Forced close path tested if time permits.

### Gate 3 — agent controls

- Agents registered with caps.
- Vendor allowlist enforced.
- Revocation blocks future opens.
- Duplicate request ID rejected.

### Gate 4 — agent developer interface

- SDK opens channel and signs voucher.
- Two different agent processes can run independently.
- MCP tool wrapper (optional) exposes the same SDK operations.

### Gate 5 — end-to-end demo

- Vendor API requires verified channel/voucher before serving.
- All displayed balances are chain-derived.
- Console activity maps to real transaction signatures.
- Reset script reproduces the flow.

## 4. Minimum acceptance scenario

Initial state: treasury = 100 test USDC; no channels; Agent A, B and C active; demo vendor allowed.

| Action | Expected result | Treasury available | Channel collateral |
|---|---|---:|---:|
| Agent A requests 70 | Success | 30 | 70 |
| Agent B requests 70 concurrently | Fail | 30 | 70 |
| Replay Agent A request ID | Fail / idempotent no-op | 30 | 70 |
| Agent A's usage settles at 25 | Vendor paid 25; unused 45 refunded | 75 | 0 |
| Agent C requests 60 | Success | 15 | 60 |
| Revoke Agent B; B requests new channel | Fail | 15 | 60 |

All amounts are example token base units converted for display using verified decimals. Use BigInt in code.

## 5. Demo recording checklist

- [ ] Confirm official submission deadline and timezone from portal.
- [ ] Confirm demo time limit; reports suggest under 3 minutes, but verify.
- [ ] Show network badge and test mint label.
- [ ] Show treasury public key and real token account.
- [ ] Show both independent agent processes.
- [ ] Show actual confirmed open transaction.
- [ ] Show failed competing transaction / error.
- [ ] Show vendor service response gated on channel/voucher.
- [ ] Show final voucher and settlement transaction.
- [ ] Show 45 returned to treasury.
- [ ] Show replay and revoke attempt denied.
- [ ] Put Explorer links on every successful transaction event.
- [ ] Prepare a localnet fallback but label it honestly.

## 6. Submission artefacts

- README: quickstart, architecture, product promise, constraints, tests, demo video.
- Repository: no secrets, all code reproducible.
- Program ID and cluster clearly documented.
- Test report: CPI, concurrency, voucher, refund and replay evidence.
- Under-time-limit demo video.
- Short pitch: “Quoranta gives autonomous agents bounded purchasing authority over one shared treasury. It funds vendor-specific Payment Channels only when policy and collateral allow, and reconciles actual usage and unused funds back to the organisation.”

## 7. What to do if time is running out

Prioritise in this order:

1. Real CPI open.
2. Real voucher settlement and refund.
3. Concurrent $70/$70 proof.
4. Agent allowlist / cap / replay / revoke.
5. Minimal professional console.
6. Demo API + agent polish.
7. Supabase / MCP polish.

If the technical core works but console scope is short, use a clean CLI + one polished state screen rather than shipping a broken dashboard. Never fake a feature to satisfy a partner track.
