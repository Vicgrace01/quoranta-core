# QUORANTA CORE — MASTER PROJECT HANDOVER

**Document status:** Project blueprint / handover
**Last reviewed:** 27 November 2026
**Competition context:** Dev3pack Global Hackathon 2026 (Solana); exact submission cutoff and final track rubric must be checked in the official portal.
**Product decision:** Build a narrowly scoped, policy-enforced shared-collateral controller for agent payments through Solana Payment Channels.
**Implementation status:** No code or working CPI integration is represented as complete in this document.

---

## 0. Read this first — instructions for the next agent

You are continuing a time-sensitive hackathon project. Do not restart product ideation, expand scope, or build a generic AI-wallet dashboard.

### Current objective

Build **Quoranta Core**: an on-chain controller that lets an organisation fund one USDC treasury account and authorise multiple independent agents to open separately addressed, vendor-specific Solana Payment Channels from that common collateral pool. Each channel has a maximum deposit, a registered agent voucher signer, and a vendor payee. The Payment Channels program handles metered cumulative vouchers, settlement, channel closure and unused-collateral refund.

Quoranta owns the policy boundary and the developer experience. It does not replace Solana Payment Channels.

### First action — do not skip

Run the CPI spike in [`TECHNICAL_SPIKE.md`](TECHNICAL_SPIKE.md). Prove that the Quoranta treasury PDA can be the `payer` in a real Payment Channels `open` CPI and that the payer's associated token account is debited. If this is blocked, stop and report the precise failure before starting UI work.

### Non-negotiable priority order

1. Pin and inspect the current Payment Channels source and program deployment.
2. Prove PDA-payer CPI for `open`.
3. Prove the full voucher → `settleAndSeal` → `distribute` → refund lifecycle.
4. Prove two concurrent $70 channel-open requests cannot both debit a $100 treasury.
5. Implement replay protection, agent revocation for new channels, and allowlists.
6. Implement two independent agent processes plus a controlled paid vendor endpoint.
7. Build a polished, chain-derived operator console.
8. Only then add optional integration polish.

### Do not

- Do not claim universal x402 or MPP compatibility until the real adapter handshake is tested.
- Do not use a vendor key as `authorized_signer`. The `authorized_signer` is the Ed25519 voucher signer. In the proposed architecture that is the agent's registered key. The vendor is the `payee`.
- Do not say revocation instantly retrieves collateral from an already-open channel. It blocks new opens; funded channels follow the Payment Channels close/grace-period lifecycle.
- Do not treat Supabase as the balance authority.
- Do not present simulated balances, fabricated transaction hashes, or a local fake as a real devnet transaction.
- Do not add ElevenLabs, Pollar, multi-chain, enterprise RBAC, DeFi yield, or voice features before the core payment lifecycle works.
- Do not build the dashboard first.

---

## 1. Product definition

### 1.1 One-sentence description

**Quoranta is the financial-authority layer that lets autonomous agents purchase metered services from a shared, policy-controlled USDC treasury without giving the agents unrestricted custody of the organisation's funds.**

### 1.2 Product description

An organisation creates a Quoranta treasury and deposits USDC into an associated token account owned by a Quoranta Program Derived Address (PDA). It registers agent identities and defines the spending boundaries those agents may operate within.

When an agent needs a paid API, inference endpoint, dataset or tool, it requests a channel. Quoranta verifies the agent signature, policy, vendor, mint, amount, expiry and request id. If authorised, Quoranta uses `invoke_signed` to call the official Solana Payment Channels program with its treasury PDA as payer. The channel program moves the requested collateral from the shared treasury token account into the channel's escrow token account.

The agent's registered Ed25519 key signs cumulative usage vouchers. The vendor is the channel payee and can verify the channel and voucher before providing/continuing the service. At the end of the session, the payee can call `settleAndSeal` with the final voucher; `distribute` pays the vendor's cumulative entitlement and returns unused collateral to the treasury. The forced-close lifecycle is available if the payee does not cooperate.

### 1.3 What the customer is buying

The customer is not buying a dashboard or an additional way to open a Payment Channel. The customer is buying:

- **Delegated financial authority:** agents get bounded purchasing mandates, not treasury private keys.
- **Shared collateral:** the organisation funds one pool rather than permanently fragmenting funds across agent wallets.
- **On-chain enforcement:** a channel cannot be opened unless actual funds can be transferred from the common treasury account and the Quoranta policy checks pass.
- **Vendor-verifiable payment commitment:** the payee can inspect the channel and escrow state on Solana rather than trusting a private buyer-side database.
- **A developer integration surface:** one SDK / MCP tool for agent runtimes to request and use covered paid services.
- **Purchase lifecycle control:** authorisation, channel creation, metered consumption, settlement, recovery and an auditable history.

### 1.4 Product category and positioning

Category: **agent financial authority / agentic payment infrastructure**.

Positioning: **one organisation treasury, many autonomous agents, bounded purchasing authority, verifiable metered payments.**

Suggested tagline: **“Give agents buying power, not your treasury keys.”**

Do not position Quoranta as:

- A new wallet.
- A new payment-channel protocol.
- A general-purpose AI agent builder.
- A generic spend analytics dashboard.
- A replacement for x402, MPP or Solana Payment Channels.
- A universal firewall for every way an agent might spend. Quoranta only controls funds and payment routes that are actually routed through it.

### 1.5 Beachhead user (hypothesis, not validated)

Initial target: developer teams and AI infrastructure builders running multiple autonomous agents that purchase repeated or metered API, inference, data or tool services using stablecoins.

Likely buyer/user:

- Developer/platform lead responsible for agent payment infrastructure.
- AI product team operating multiple agents with external paid tools.
- API provider wanting verifiable escrow-backed agent sessions.

Pain hypotheses to validate:

1. Separate funded wallets fragment working capital and make central oversight harder.
2. A buyer-side database or broker is not a trustless payment guarantee for an external vendor.
3. Metered agent usage creates a need to authorise a ceiling up front but settle only actual usage.
4. Developers do not want to reimplement wallet custody, channel lifecycle, voucher formats, replay handling and refund/reconciliation in every agent application.

These are hypotheses. Do not claim paying demand, adoption or a market size without evidence.

---

## 2. Product strategy and decision history

### 2.1 Revision 1 — rejected

Original concept: general-purpose shared treasury / multi-agent spend dashboard with off-chain atomic reservations.

Why it was rejected:

- PostgreSQL transactions / row-level locking can enforce the same internal concurrency invariant for one trusted organisation.
- PocketMon, Tandem and other products already cover significant portions of agent spend policy, group budgets, wallet controls and approvals.
- A dashboard with a balance and an approval button did not justify a Solana-specific implementation.

### 2.2 Revision 2 — current

Current concept: policy-enforced Quoranta treasury PDA funding multiple official Solana Payment Channels via CPI.

What materially changes:

- The financial limit is enforced by actual token movement into channel escrow, not just an off-chain reservation row.
- All channels are funded from the same writable treasury token account.
- The external payee can verify that the channel PDA is funded on-chain.
- Quoranta adds the policy and agent identity layer above the existing channel primitive.

What is still not new:

- Payment channel escrow, cumulative vouchers, metered usage and channel settlement already exist in the upstream program.
- A single payer can already open multiple channels from one token account.
- PDA signing and CPI are generic Solana capabilities.
- The policy/controller and developer workflow are Quoranta's contribution; the underlying primitive is reused.

### 2.3 The feature-vs-company test

Quoranta is only worth continuing as a standalone product if users value the integrated outcome beyond what they can assemble themselves:

> A developer can give multiple agent runtimes controlled purchasing mandates over a common treasury and have those purchases funded, metered and reconciled through verifiable vendor-specific payment channels using one stable integration surface.

The hackathon submission needs to prove the product wedge, not claim it has already validated a company. Longer-term defensibility must come from developer adoption, reliable integrations, agent identity/policy workflows, payment-route coverage, vendor acceptance and operational trust — not merely from a small Anchor program.

### 2.4 Score history — do not average

Independent evaluations produced materially different scores because they did not all score the same thing or assume the same implementation state. Examples included low-50s concept estimates, high-50s/low-60s estimates, and optimistic scores near 70 under stronger technical/market assumptions.

Interpretation:

- Narrowing improved product differentiation and Solana relevance.
- Narrowing increased CPI integration and delivery risk.
- A concept-potential score is not the same as a realistic hackathon-submission score.
- No score is earned until the relevant capability is implemented and demonstrated.

Current internal target: aim for a high-quality, truthful submission with a working on-chain payment lifecycle. Do not represent any previous AI score as an official judging prediction.

---

## 3. MVP scope

### 3.1 Must build

**On-chain Quoranta controller**

1. Initialise one treasury PDA and its canonical USDC token account.
2. Register an agent and its maximum channel deposit.
3. Register an approved vendor/payee for the treasury (or agent-specific vendor access if needed).
4. Open a Payment Channel through CPI, with Quoranta treasury PDA as payer.
5. Bind the channel's `authorized_signer` to the registered agent Ed25519 key.
6. Bind the `payee` to the approved vendor key.
7. Create a one-time request receipt / request-ID PDA to prevent duplicate channel creation.
8. Revoke an agent so it cannot open new channels.
9. Provide a treasury pause switch if feasible without threatening the core test.

**Agent SDK / broker**

1. Request a paid service / channel from Quoranta.
2. Build and sign the on-chain request with the registered agent key.
3. Include the separate rent-payer signer in the open transaction.
4. Derive channel PDA and escrow ATA using the official channel rules/client.
5. Sign cumulative Ed25519 vouchers with the same authorised agent key.
6. Submit the correct MPP/session or controlled demo-vendor protocol envelope.
7. Handle transaction confirmation, expired blockhash/open-slot retry and idempotent retry.

**Demo vendor**

1. Advertise a priced metered endpoint.
2. Return a clear test challenge / channel-opening instruction.
3. Verify that the correct channel exists and is open, with the expected payer, payee, mint, authorised signer and deposit.
4. Deliver a resource only after its payment condition passes.
5. Verify agent-signed cumulative vouchers.
6. As payee, call `settleAndSeal` with the final voucher when session ends.
7. Call `distribute` to pay the vendor and refund unused collateral.

**Demo console**

1. Display treasury available token balance from chain.
2. Display channels and their state from actual channel accounts / transaction data.
3. Display agent status and policies from on-chain PDAs.
4. Display a live event feed for requests, approvals, opens, voucher activity, settlements, refunds and rejections.
5. Offer an agent-revoke action that blocks future channel openings.

### 3.2 Defer or cut

- Multi-chain support.
- Arbitrary x402 scheme support; start with a controlled channel-session flow.
- Universal MPP compatibility; demonstrate a controlled MPP-style/vendor adapter only after protocol details are verified.
- Enterprise SSO, complex team RBAC and billing exports.
- Voice UI / ElevenLabs.
- Pollar wallet integration until custom instruction signing requirements are proven and it does not delay core work.
- Marketplace / vendor directory.
- DeFi yield, lending or pooled investment functions.
- Complex dashboards, AI-generated financial recommendations and multi-agent orchestration framework.
- Mainnet production deployment during the hackathon.

---

## 4. Technical foundation: verified facts and caveats

### 4.1 Upstream Payment Channels

Official repository: <https://github.com/solana-foundation/payment-channels>

Mainnet program ID documented in upstream README: `CHNLxYvVA28MJP9PrFuDXccuoGXAx7jBacfLEkahyGsX`.

The upstream program is implemented in Pinocchio. Its README states that it is live on mainnet and supports MPP `session` and x402 `upto` patterns. The program escrows a ceiling and later settles cumulative signed usage vouchers; unused funds are returned after the channel is sealed and distributed.

**Caveat:** the detailed `docs/003-program-instructions.md` instruction reference labels itself `Status: Draft`. Pin and inspect the exact source commit and generated clients before writing CPI code. Do not treat this handover's ABI summary as a substitute for the pinned source and deployed-program verification.

### 4.2 Roles — critically important

| Role | Quoranta design | Meaning |
|---|---|---|
| `payer` | Quoranta treasury PDA | Owns the treasury token account and funds the channel. It signs the CPI using `invoke_signed`. |
| `rent_payer` | Separate operator / fee-payer keypair for MVP | Pays SOL rent for the channel PDA and escrow ATA. It does not control USDC in the treasury. |
| `payee` | Vendor public key | Receives the vendor's share when the channel is distributed; signs cooperative `settleAndSeal`. |
| `authorized_signer` | Registered agent Ed25519 public key | Signs the 50-byte cumulative payment voucher off-chain. It does not sign the upstream `open` instruction as a transaction account signer. |

**Never invert `payee` and `authorized_signer`.** Doing so could allow a vendor to authorise the full escrow as a valid voucher. The voucher key should be controlled by the payer/agent side according to the channel policy.

For the Quoranta wrapper, require the agent to sign the outer `open_agent_channel` request, and use that same agent public key as `authorized_signer`. The outer transaction also includes a separate `rent_payer` signer. The Payment Channels `open` CPI sees the treasury PDA as the `payer` signer, the rent payer as signer, and the agent key as the `authorized_signer` public key.

### 4.3 `open` account ordering

The current instruction reference lists 14 exact account roles for `open`. The handler rejects missing or extra accounts. Use the generated client / pinned source, not a hand-maintained loose account array.

| Index | Account | Required privilege | Quoranta value |
|---:|---|---|---|
| 0 | `payer` | signer + writable | Treasury PDA (PDA signer via `invoke_signed`) |
| 1 | `rent_payer` | signer + writable | Separate SOL-funded signer |
| 2 | `payee` | readonly | Vendor key |
| 3 | `mint` | readonly | Configured USDC / test stablecoin mint |
| 4 | `authorized_signer` | readonly | Registered agent Ed25519 public key |
| 5 | `channel` | writable | PDA derived by Payment Channels |
| 6 | `payer_token_account` | writable | Canonical ATA of treasury PDA for mint/program |
| 7 | `channel_token_account` | writable | Canonical escrow ATA owned by channel PDA |
| 8 | `token_program` | readonly | Approved SPL Token or Token-2022 program |
| 9 | `system_program` | readonly | System Program |
| 10 | `rent` | readonly | Rent sysvar as required by current ABI |
| 11 | `associated_token_program` | readonly | Associated Token Program |
| 12 | `event_authority` | readonly | Upstream event authority PDA |
| 13 | `self_program` | readonly | Payment Channels program account used by its event CPI |

The exact program ID and any ABI details must be verified at the pinned upstream commit. No extra accounts are accepted for `open` by the current instruction reference.

### 4.4 `open` instruction data and derived accounts

Current documented argument wire order after the instruction discriminator:

` salt(u64 LE) || deposit(u64 LE) || grace_period(u32 LE) || open_slot(u64 LE) || count(u32 LE) || entries(count × 34 bytes) `

Each active distribution entry is `recipient (32 bytes) || bps (u16 LE)`.

Channel PDA seeds:

`[b"channel", payer, payee, mint, authorized_signer, salt_u64_le, open_slot_u64_le]`

Channel escrow token account: canonical ATA owned by the channel PDA for the selected mint/token program.

Important constraints from the current instruction reference:

- `deposit` must be non-zero.
- `grace_period` must be non-zero.
- `open_slot` must be no later than the current slot and no more than 1,500 slots old.
- `salt` disambiguates channels with the same payer/payee/mint/signer tuple.
- The reference recommends grinding salt off-chain so both the channel PDA and escrow ATA have bump 255 to reduce on-chain derivation compute.
- Distribution preimage is committed by SHA-256 at `open` and must be reproduced at `distribute`.
- A zero-entry distribution (`count == 0`) is documented as legal and makes the payee receive 100% of the channel's payment pool. This is appropriate for the simple one-vendor hackathon demo, but verify it against the pinned source/client.

### 4.5 Voucher and settlement facts

The current Payment Channels README / state-machine ADR specifies a 50-byte Ed25519-signed voucher payload:

| Field | Size | Encoding |
|---|---:|---|
| Magic/version | 2 bytes | `[0x56, 0x01]` |
| Channel ID | 32 bytes | Channel PDA bytes |
| Cumulative amount | 8 bytes | `u64` little-endian, token base units |
| Expiry | 8 bytes | `i64` little-endian Unix timestamp; zero disables expiry |

The Ed25519 precompile instruction must immediately precede voucher-bearing `settle` or `settleAndSeal` according to the current ABI. Voucher signer must equal `Channel.authorized_signer`. Cumulative amount must be greater than the previous settled watermark and no greater than the channel deposit. The voucher must be fresh if expiry is set.

For the happy-path demo:

1. Open the channel with `authorized_signer = agent public key` and `payee = demo vendor public key`.
2. Agent signs cumulative vouchers for service usage (e.g. 5, 10, 15, 20, 25 USDC in base units).
3. Vendor verifies the voucher signatures off-chain while serving the requests.
4. At the end, vendor (payee signer) submits a transaction containing the agent's final Ed25519 voucher precompile immediately before `settleAndSeal`.
5. Call permissionless `distribute` with the correct distribution preimage and token accounts.
6. For a 70 USDC deposit and 25 USDC final cumulative usage, vendor receives 25 and 45 returns to the treasury (assuming 0-entry 100%-payee split and no unusual mint/account condition).

### 4.6 Channel lifecycle and recovery

Current documented instructions:

| Instruction | Caller / signer | Effect |
|---|---|---|
| `open` | Payer signer | Creates channel PDA, creates escrow ATA, transfers deposit |
| `settle` | Permissionless caller + immediately preceding Ed25519 voucher precompile | Advances cumulative settled watermark |
| `topUp` | Payer signer | Adds deposit to open channel |
| `settleAndSeal` | Payee signer; optional voucher precompile immediately before | Optionally applies final voucher and seals |
| `requestClose` | Payer signer | Starts forced-close grace period |
| `seal` | Permissionless after grace | Changes CLOSING to SEALED |
| `distribute` | Permissionless | Pays vendor split, refunds unused amount on SEALED, closes escrow; may need later reclaim for PDA rent |
| `withdrawPayer` | Payer signer | One-shot payer refund after SEALED |
| `reclaim` | Permissionless after open-slot window | Deallocates a fully drained DISTRIBUTED channel and returns channel rent to rent payer |

Quoranta must expose a wrapper that lets the treasury PDA call `requestClose` via CPI. An agent revocation only blocks new channel openings. Existing channel collateral remains in the channel until the channel's own close/seal/distribute lifecycle returns it. Do not claim immediate clawback.

### 4.7 Concurrency invariant

The crucial invariant is enforced by actual token movement from one common writable treasury token account, not a Quoranta database counter:

`sum(successfully opened channel deposits) <= funds actually available in the treasury token account at each transaction execution`

If two transactions both attempt to debit 70 USDC from the same 100 USDC account, the account is writable in both transactions. The runtime serialises conflicting writes; after the first successful transfer, the second transfer should fail for insufficient funds. This must be proven with real integration tests, not asserted from theory alone.

### 4.8 Accounting caveat

Do not use raw escrow ATA balance as the only source of truth. Upstream documentation says the channel account fields — including `deposit`, `settled`, `payout_watermark`, `payer_withdrawn_at` and status — are authoritative for pending settlement calculations. Third parties can prefund accounts and token balance can differ from the protocol's accounted amount.

Suggested console labels:

- **Available:** actual balance of the treasury's canonical USDC token account.
- **Locked in active channels:** calculated from channel account state; do not equate it blindly to raw escrow ATA token balance.
- **Usage authorised / settled watermark:** cumulative voucher amount accepted by the channel program.
- **Paid to vendors:** derive from confirmed distribution transaction/accounting events, not from the `settled` watermark alone.
- **Returned:** confirmed payer refund from terminal distribution / withdraw event.

For the small demo, close and distribute the channel once at the end, so the state projection is easier to validate.

### 4.9 x402 / MPP scope

Official Solana docs distinguish x402 and MPP headers and payment models. Payment Channels are associated with x402 `upto` and MPP `session` use cases, but the standards have different request/credential/receipt formats. A Quoranta PDA-payer path is not automatically plug-and-play with every existing client/facilitator. Start with a controlled test vendor and accurately label the adapter. Only advertise a protocol/network/scheme after a full end-to-end test.

---

## 5. Proposed monorepo structure

This is a recommended structure, not an existing repository. Keep Rust and TypeScript in one repository so the program, SDK, vendor and UI share one versioned interface.

```text
quoranta/
├── README.md
├── PROJECT_HANDOVER.md              # copy this master handover into repo root
├── CONTRIBUTING.md
├── LICENSE
├── .gitignore
├── .editorconfig
├── .env.example
├── .github/
│   └── workflows/
│       ├── ci.yml
│       └── security.yml
├── docs/
│   ├── ARCHITECTURE.md
│   ├── BUILD_PLAN.md
│   ├── TECHNICAL_SPIKE.md
│   ├── SECURITY.md
│   ├── DEMO_SCRIPT.md
│   ├── API.md
│   └── adr/
│       ├── 0001-product-boundary.md
│       ├── 0002-payment-channels-cpi.md
│       └── 0003-accounting-and-indexing.md
├── programs/
│   └── quoranta-controller/
│       ├── Cargo.toml
│       ├── src/
│       │   ├── lib.rs
│       │   ├── state/
│       │   │   ├── treasury.rs
│       │   │   ├── agent_policy.rs
│       │   │   ├── vendor_policy.rs
│       │   │   └── request_receipt.rs
│       │   ├── instructions/
│       │   │   ├── init_treasury.rs
│       │   │   ├── register_agent.rs
│       │   │   ├── register_vendor.rs
│       │   │   ├── open_agent_channel.rs
│       │   │   ├── revoke_agent.rs
│       │   │   ├── pause_treasury.rs
│       │   │   └── request_close_channel.rs
│       │   ├── cpi/
│       │   │   ├── payment_channels.rs
│       │   │   └── token.rs
│       │   ├── errors.rs
│       │   ├── events.rs
│       │   └── constants.rs
│       └── tests/                   # Rust/program tests if kept beside program
├── packages/
│   ├── sdk/
│   │   ├── src/
│   │   │   ├── client.ts
│   │   │   ├── pda.ts
│   │   │   ├── policies.ts
│   │   │   ├── channel.ts
│   │   │   ├── vouchers.ts
│   │   │   ├── requests.ts
│   │   │   └── index.ts
│   │   └── package.json
│   ├── payment-channels-adapter/
│   │   ├── src/
│   │   │   ├── open.ts
│   │   │   ├── close.ts
│   │   │   ├── distribute.ts
│   │   │   ├── derive.ts
│   │   │   └── types.ts
│   │   └── package.json
│   ├── agent-mcp/
│   │   ├── src/
│   │   │   ├── server.ts
│   │   │   ├── tools/
│   │   │   │   ├── request_payment.ts
│   │   │   │   ├── get_budget.ts
│   │   │   │   └── list_channels.ts
│   │   │   └── index.ts
│   │   └── package.json
│   └── shared/
│       ├── src/
│       │   ├── config.ts
│       │   ├── types.ts
│       │   └── format.ts
│       └── package.json
├── apps/
│   ├── console/
│   │   ├── app/
│   │   ├── components/
│   │   ├── hooks/
│   │   ├── lib/
│   │   │   ├── solana/
│   │   │   ├── supabase/
│   │   │   └── indexer/
│   │   └── package.json
│   ├── demo-vendor/
│   │   ├── src/
│   │   │   ├── server.ts
│   │   │   ├── challenge.ts
│   │   │   ├── voucher-verifier.ts
│   │   │   ├── service.ts
│   │   │   └── settlement.ts
│   │   └── package.json
│   └── demo-agents/
│       ├── src/
│       │   ├── research-agent.ts
│       │   ├── verify-agent.ts
│       │   ├── analysis-agent.ts
│       │   ├── race.ts
│       │   └── run-demo.ts
│       └── package.json
├── supabase/
│   ├── migrations/
│   ├── seed.sql
│   └── config.toml
├── tests/
│   ├── integration/
│   │   ├── cpi-open.test.ts
│   │   ├── voucher-settlement.test.ts
│   │   ├── concurrent-open.test.ts
│   │   ├── replay.test.ts
│   │   └── revocation.test.ts
│   ├── e2e/
│   │   └── demo-flow.spec.ts
│   └── fixtures/
│       ├── payment-channels-commit.txt
│       └── test-mint.json
├── scripts/
│   ├── check-upstream.sh
│   ├── localnet-up.sh
│   ├── localnet-down.sh
│   ├── deploy-devnet.sh
│   ├── seed-devnet.ts
│   ├── grind-channel-salt.ts
│   └── verify-demo-state.ts
├── Anchor.toml
├── Cargo.toml
├── rust-toolchain.toml
├── package.json
├── pnpm-workspace.yaml
├── pnpm-lock.yaml
└── tsconfig.base.json
```

### Structure rules

- `programs/quoranta-controller` is the only custom on-chain program for the MVP.
- `packages/payment-channels-adapter` owns all upstream ABI/derivation/settlement details. Do not scatter upstream account ordering through the app.
- `packages/sdk` is the primary developer interface.
- `packages/agent-mcp` exposes the same SDK operations as MCP tools; MCP is not the payment protocol.
- `apps/demo-vendor` is test infrastructure and should be plainly labelled as a demo vendor.
- `apps/demo-agents` contains separate agent processes/keys and a deterministic demo scenario.
- `apps/console` is an operator console, not the source of truth.
- Supabase is a read/index/auth layer. On-chain state is authoritative for money and policies that the program enforces.
- Keep build and generated artifacts out of source control unless needed for reproducible tests.

---

## 6. Proposed system architecture

```mermaid
flowchart TD
  Owner[Organisation owner] --> Console[Quoranta Console]
  Console --> Chain[(Solana: Quoranta Controller)]
  Chain --> Treasury[Treasury PDA + USDC ATA]
  Chain --> Policies[Agent and Vendor Policy PDAs]
  AgentA[Agent A process + Ed25519 key] --> SDK[Quoranta TypeScript SDK]
  AgentB[Agent B process + Ed25519 key] --> SDK
  AgentC[Agent C process + Ed25519 key] --> SDK
  SDK --> Chain
  Chain -->|invoke_signed: payer = Treasury PDA| PC[Solana Payment Channels program]
  PC --> Escrow[Channel PDA + escrow ATA]
  AgentA -->|signed cumulative vouchers| Vendor[Demo Vendor / API provider]
  AgentB -->|signed cumulative vouchers| Vendor
  Vendor -->|verify channel + vouchers| PC
  PC -->|settle, seal, distribute, refund| Treasury
  Chain --> Indexer[Event / account indexer]
  PC --> Indexer
  Indexer --> Supabase[(Supabase projection / realtime)]
  Supabase --> Console
```

### Responsibility boundaries

| Layer | Owns | Must not own |
|---|---|---|
| Quoranta on-chain program | Treasury authority, agent/vendor policy, channel-open permission, request idempotency, CPI to Payment Channels | HTTP content delivery, LLM reasoning, off-chain secret storage |
| Payment Channels | Channel escrow, voucher watermark, settlement, seal, refund and channel rent lifecycle | Organisation-level agent registration and policies |
| Agent SDK / MCP | Request construction, agent signer, channel derivation, voucher signing, retries and protocol adapter | Treasury custody or policy bypass |
| Demo vendor | HTTP challenge, resource delivery, payee signing, voucher verification, payee-side close/settlement | Ability to move unrelated treasury funds |
| Console | User-facing operations, display and owner actions | Authoritative balances or unverified client-side approvals |
| Supabase | Auth, membership, event projections, notification state, realtime UI | Authoritative USDC balance, channel state or policy enforcement |

---

## 7. On-chain account model (proposal)

Account seeds are proposals; freeze them only after implementation and bump/size tests. All seed inputs must be deterministic and bounded.

### 7.1 Treasury PDA

Suggested seeds: `[b"treasury", owner_pubkey, treasury_id_32]`.

Fields:

- `version: u8`
- `bump: u8`
- `owner: Pubkey`
- `treasury_id: [u8; 32]`
- `mint: Pubkey`
- `token_program: Pubkey`
- `paused: bool`
- `created_at: i64`
- `policy_nonce: u64` (optional versioning)

The treasury PDA is the token authority for the canonical ATA. The owner retains authority to change policies and pause the treasury, but must not have a direct code path that bypasses the policy controller if the product promise is strict program enforcement. Document any admin withdrawal path separately and protect it with an owner signature / multisig.

### 7.2 AgentPolicy PDA

Suggested seeds: `[b"agent", treasury_pda, agent_pubkey]`.

Fields:

- `treasury: Pubkey`
- `agent: Pubkey`
- `is_active: bool`
- `max_channel_deposit: u64`
- `expires_at: i64` (0 = no expiry, if this convention is adopted)
- `created_at: i64`
- `bump: u8`

MVP can use a single maximum channel deposit per agent. Do not add complicated daily/rolling budget counters until the product truly needs them. The actual shared pool ceiling is enforced by treasury token transfers.

### 7.3 VendorPolicy PDA

Suggested seeds: `[b"vendor", treasury_pda, vendor_pubkey]`.

Fields:

- `treasury: Pubkey`
- `vendor: Pubkey`
- `is_allowed: bool`
- `max_channel_deposit: u64` (optional extra guard)
- `created_at: i64`
- `bump: u8`

For the MVP, allowlist one demo vendor and one payment mint. Avoid dynamic policy languages.

### 7.4 RequestReceipt PDA

Suggested seeds: `[b"request", treasury_pda, agent_pubkey, request_id_hash_32]`.

Fields:

- `treasury: Pubkey`
- `agent: Pubkey`
- `request_id_hash: [u8; 32]`
- `channel: Pubkey`
- `payee: Pubkey`
- `deposit: u64`
- `created_slot: u64`
- `bump: u8`

Creating this account and opening the channel must happen in the same Quoranta instruction/transaction so a failed CPI rolls back the receipt creation. A duplicate request ID should fail account initialisation and must not cause a second deposit. Decide and test how long receipts are retained; do not close them immediately if doing so would permit replay.

### 7.5 Events

Emit structured events for indexing:

- `TreasuryCreated`
- `AgentRegistered`
- `AgentRevoked`
- `VendorAllowed`
- `VendorRemoved`
- `ChannelOpenRequested`
- `ChannelOpened`
- `ChannelOpenRejected` (on-chain failures revert; rejection reasons may instead be logged by SDK/API — do not imply reverted transactions emit committed events)
- `TreasuryPaused`

The Payment Channels program emits its own events for channel lifecycle. Index those separately and join by channel PDA. Avoid writing fake settlement events from the UI.

---

## 8. Program instruction design

### 8.1 Required instructions

1. `init_treasury(treasury_id, mint, token_program)`
2. `register_agent(agent, max_channel_deposit, expiry)`
3. `revoke_agent(agent)`
4. `allow_vendor(vendor, optional_max)`
5. `remove_vendor(vendor)`
6. `open_agent_channel(request_id, payee, deposit, salt, open_slot, grace_period, distribution_preimage)`
7. `request_close_channel(channel)` — CPI to Payment Channels `requestClose` with treasury PDA as payer.
8. `pause_treasury()` / `resume_treasury()` if time allows.

`open_agent_channel` checks, in this order:

1. Treasury is not paused.
2. Agent account is a signer of the outer Quoranta instruction.
3. AgentPolicy PDA is derived from this treasury and signer; it exists, is active and has not expired.
4. VendorPolicy PDA is derived from this treasury and payee; it exists and is allowed.
5. `deposit > 0` and `deposit <= agent.max_channel_deposit` and any vendor cap.
6. Mint and token program equal the treasury's configured values.
7. Request ID has not been used.
8. `open_slot` meets Payment Channels' current slot window. The SDK fetches a fresh slot and re-derives if the transaction expires.
9. The passed Payment Channels program key equals the pinned official program ID.
10. All required token, system, rent, ATA, event-authority and self-program accounts equal the expected IDs/PDAs.
11. Create a `RequestReceipt` PDA and call `open` with the treasury PDA signer seeds.
12. Emit `ChannelOpened` with the derived channel address and request ID hash.

Use the smallest policy surface that can be demonstrated. Do not let the caller pass an arbitrary program to CPI into.

### 8.2 Instruction account design

The Quoranta wrapper instruction will have its own account list. Among those accounts it must receive the exact 14 Payment Channels `open` accounts in the order expected by the pinned upstream ABI. Prefer a typed internal struct / helper that constructs the `Instruction` and `AccountInfo` array. Never rely on a caller-provided unvalidated `remaining_accounts` list.

### 8.3 Error taxonomy

Define explicit custom errors:

- `TreasuryPaused`
- `UnauthorizedOwner`
- `AgentNotSigner`
- `AgentNotRegistered`
- `AgentRevoked`
- `AgentExpired`
- `VendorNotAllowed`
- `DepositZero`
- `AgentDepositCapExceeded`
- `VendorDepositCapExceeded`
- `MintNotSupported`
- `TokenProgramNotSupported`
- `RequestAlreadyUsed`
- `InvalidPaymentChannelsProgram`
- `InvalidPaymentChannelsAccount`
- `InvalidOpenSlot`
- `ChannelPdaMismatch`
- `InvalidTreasuryTokenAccount`

Keep upstream CPI errors visible in logs and mapped to useful SDK-facing messages where possible. Do not swallow them as a generic failure.

---

## 9. SDK / MCP / API design

### 9.1 SDK first

The TypeScript SDK is the developer product. The console is a client of the same SDK.

Proposed package: `@quoranta/sdk`.

Example high-level interface (illustrative; types are not implemented yet):

```ts
const quoranta = new QuorantaClient({
  cluster: "devnet",
  rpcUrl: process.env.SOLANA_RPC_URL!,
  programId: QUORANTA_PROGRAM_ID,
});

const channel = await quoranta.requestChannel({
  treasury: treasuryAddress,
  agentSigner,
  rentPayerSigner,
  payee: vendorAddress,
  amount: 70_000_000n, // 70 USDC at 6 decimals; verify mint decimals
  requestId: crypto.randomUUID(),
  gracePeriodSeconds: 60,
});

// Agent signs cumulative vouchers using its registered Ed25519 key.
const voucher = await quoranta.signVoucher({
  agentSigner,
  channel: channel.address,
  cumulativeAmount: 25_000_000n,
  expiresAt: Math.floor(Date.now() / 1000) + 300,
});
```

Do not copy this illustrative API into code without deciding exact types, bigint/base-unit policy, signer interfaces, retries and return shapes.

### 9.2 SDK operations

- `deriveTreasuryPda(owner, treasuryId)`
- `deriveAgentPolicyPda(treasury, agent)`
- `deriveVendorPolicyPda(treasury, vendor)`
- `deriveRequestReceiptPda(treasury, agent, requestIdHash)`
- `derivePaymentChannelAccounts(input)`
- `findSaltForLowBump(input)` (optimisation; only after correctness)
- `buildInitTreasuryInstruction(input)`
- `buildRegisterAgentInstruction(input)`
- `buildOpenAgentChannelInstruction(input)`
- `buildRevokeAgentInstruction(input)`
- `buildVoucher(input)` / `signVoucher(input)`
- `fetchTreasuryState(address)`
- `fetchAgentPolicies(treasury)`
- `fetchChannelState(channel)`
- `buildRequestCloseInstruction(input)`

### 9.3 Agent MCP server

Only expose a small safe tool surface:

- `quoranta.get_treasury_status`
- `quoranta.request_paid_service`
- `quoranta.get_channel_status`
- `quoranta.list_authorised_vendors`

The MCP server must call the SDK and program. It must not implement a separate policy authority that can disagree with on-chain state. If the MCP server is used in the demo, show an agent actually calling a paid tool, not just a chat window pretending to pay.

### 9.4 Demo vendor API

Start with one metered endpoint and a vendor keypair:

- `GET /research` or `POST /tool` returns a payment/channel challenge if no accepted channel credential exists.
- SDK / agent opens a channel through Quoranta.
- Agent sends channel address / signed voucher credential.
- Vendor verifies the channel account against expected payee, payer treasury PDA, mint, agent signer and deposit.
- Vendor delivers service and validates cumulative vouchers.
- Vendor signs `settleAndSeal` as payee at end of session and calls `distribute`.

This is controlled demo infrastructure. It is not a production universal facilitator.

---

## 10. Frontend / operator console

### 10.1 Purpose

The console is for the organisation operator to understand and control the agent financial-authority system. It is not the product's primary differentiator.

### 10.2 Main screen

Visual hierarchy:

1. Treasury summary: available, channel-locked, total allocated / accounted.
2. Agent roster: identity, active/revoked, maximum channel size, latest activity.
3. Active channels: vendor, agent, deposit, cumulative voucher amount, state, time opened.
4. Recent activity: request accepted/rejected, channel opened, voucher advanced, settled, refunded.
5. Owner controls: fund treasury, register agent, allow vendor, revoke agent, pause treasury.

### 10.3 Design direction

Use a polished infrastructure-operations console, not a generic fintech landing page.

- Dark, high-contrast interface; dark graphite/navy surface, restrained cyan/blue accent, green for confirmed settlement and red/amber for blocked/risk states.
- Strong typography and compact numerical hierarchy.
- Use real transaction status and link out to Solana Explorer.
- Show a request timeline / channel lifecycle, not just cards with totals.
- Animate only meaningful transitions: request submitted, channel opened, voucher accepted, settlement and refund.
- Distinguish `available`, `locked`, `usage authorized`, `paid`, and `refunded`; do not collapse them into one “spent” number.
- Include clear “Devnet / test token” indicator on all demo screens.
- Responsive desktop-first for judge screen recording, but no broken mobile layout.

### 10.4 Frontend stack

- Next.js App Router + TypeScript.
- Tailwind CSS and shadcn/ui for accessible primitives.
- Lucide icons.
- Motion/Framer Motion sparingly for status transitions.
- `@solana/kit` or the official generated Payment Channels TypeScript client for chain address/transaction/account interactions; choose one canonical Solana JS interface after checking compatibility and avoid mixing web3.js and Kit unnecessarily.
- TanStack Query or equivalent for cache/refetch patterns; do not cache money as authoritative.
- Supabase Auth and Realtime for user session / indexed event feed only.

---

## 11. Tools and technology choices

### 11.1 On-chain

| Need | Recommended tool | Notes |
|---|---|---|
| Language | Rust | Use stable Rust toolchain compatible with current Solana/Anchor toolchain. Pin it. |
| Quoranta framework | Anchor for MVP unless CPI constraints suggest otherwise | Anchor is a productivity choice. CPI into Pinocchio Payment Channels can be constructed with raw Solana `Instruction` + `invoke_signed`. Verify the actual ABI. |
| CPI | `invoke_signed` | Treasury PDA signs as Payment Channels payer. Validate every program ID and account. |
| Token | SPL Token / Token-2022 interface, but MVP should use one specific mint/program | Start with the same token program/mint that the selected Payment Channels deployment supports. Do not claim generic mint support without tests. |
| Local chain | `solana-test-validator` / project-supported local validator harness | Must load/deploy a matching Payment Channels program and Quoranta program. |
| Program testing | Anchor integration tests and/or `solana-program-test` | Prefer repeatable tests over manual explorer checks alone. |
| Formatting/lint | `cargo fmt`, `cargo clippy`, Rust tests | CI required. |

### 11.2 TypeScript / agent tooling

| Need | Recommended tool | Notes |
|---|---|---|
| Runtime | Node.js LTS supported by Solana SDKs | Pin in `.nvmrc` / tool config after confirming dependency compatibility. |
| Package manager | pnpm workspaces | One lockfile; fast monorepo installs. |
| Language | TypeScript strict mode | Use `bigint` for token base units; never represent on-chain token amounts as floating-point dollars. |
| Solana JS | `@solana/kit` and/or official generated client | Solana's current MPP examples use `@solana/kit`; verify upstream generated Payment Channels client API before choosing. |
| Agent interface | MCP TypeScript SDK | Optional after the direct SDK works. MCP is a tool interface, not a payment rail. |
| HTTP server | Fastify or Hono | Pick one; use the smallest reliable controlled demo server. |
| Tests | Vitest for TS; Node test tools if simpler | Unit-test derivations, serialization, voucher and idempotency. |
| E2E | Playwright only after the on-chain workflow passes | Use for console demo and screenshots. |

### 11.3 Frontend / backend

- Next.js App Router / React / TypeScript.
- Tailwind + shadcn/ui + Lucide.
- Supabase for auth, organisation membership, indexed chain events and Realtime projection.
- Optional small indexer worker to fetch transaction logs and current channel state.
- Do not add a separate backend service unless the demo flow needs it; the agent SDK and demo vendor can run independently.

### 11.4 CI / repo hygiene

- GitHub Actions.
- `cargo fmt --check`, `cargo clippy`, program build and tests.
- `pnpm lint`, `pnpm typecheck`, `pnpm test`, console production build.
- Secret scanning / dependency audit.
- `.env.example`, `.gitignore`, no keypairs in repo.
- Pin upstream Payment Channels commit SHA in `tests/fixtures/payment-channels-commit.txt` and note deployed program ID/cluster.

### 11.5 Avoid tool sprawl

Do not add Prisma, Redis, Kafka, Kubernetes, Docker Compose, a graph database or a custom indexing platform for the MVP. Supabase/PostgreSQL is adequate for auth and event projections. The on-chain program is the financial authority.

---

## 12. Environment and configuration

Suggested `.env.example` (fill only after confirming cluster and mint):

```dotenv
# Network — keep devnet/localnet explicit; never default to mainnet for a demo
SOLANA_CLUSTER=devnet
SOLANA_RPC_URL=
SOLANA_WS_URL=

# Program IDs — fill from actual deployment / pinned upstream source
QUORANTA_PROGRAM_ID=
PAYMENT_CHANNELS_PROGRAM_ID=CHNLxYvVA28MJP9PrFuDXccuoGXAx7jBacfLEkahyGsX
USDC_MINT=
TOKEN_PROGRAM_ID=
ASSOCIATED_TOKEN_PROGRAM_ID=

# Supabase: optional until the chain-first MVP works
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

# Server/development-only paths. Do not commit key material.
RENT_PAYER_KEYPAIR_PATH=
DEMO_VENDOR_KEYPAIR_PATH=
AGENT_KEY_DIR=
```

Do not invent or assume the Devnet Payment Channels program ID. Verify whether the mainnet ID is deployed on the intended cluster. If not, deploy a build of the pinned upstream source to localnet/devnet or use the actual supported environment. If you use a custom test mint, label it prominently as a test stablecoin; do not call it official USDC.

Secrets policy:

- Agent signing keys stay in the agent process / local ignored key directory for the hackathon.
- Treasury PDA has no private key.
- Rent payer key may sign SOL rent / transaction fees but cannot move treasury USDC.
- Vendor key is separate and only controls the vendor payee identity / cooperative close.
- Supabase service-role key is server-only; never expose as `NEXT_PUBLIC_*`.
- Never commit `id.json`, `.keypair`, seed phrases, API keys, JWT signing secrets or RPC private URLs.

---

## 13. Test strategy and acceptance criteria

### 13.1 Gate 0 — upstream verification

- [ ] Clone upstream Payment Channels repository.
- [ ] Record `git rev-parse HEAD`.
- [ ] Inspect `README.md`, `docs/003-program-instructions.md`, `docs/001-payment-channel-state-machine.md`, generated Rust/TS clients and relevant source handlers.
- [ ] Record official program ID and cluster availability.
- [ ] Confirm the program binary at the target cluster matches the version / ABI being integrated, or deploy a pinned local/devnet build.
- [ ] Record token program and test mint used.

### 13.2 Gate 1 — CPI proof (highest priority)

- [ ] Build minimal Quoranta program with one `open_agent_channel` instruction.
- [ ] Create treasury PDA and canonical token account owned by it.
- [ ] Mint / transfer test stablecoin into treasury.
- [ ] Include agent signer, separate rent-payer signer and all exact Payment Channels accounts.
- [ ] Invoke Payment Channels `open` with treasury PDA signer seeds.
- [ ] Verify channel account is created and its state identifies the expected payer/payee/mint/authorized signer/deposit.
- [ ] Verify treasury token account decreased by exactly deposit and channel escrow received it.
- [ ] Verify program IDs and account ordering are exact; no arbitrary CPI target.

**Pass:** a confirmed localnet/devnet transaction creates a real channel and transfers the deposit from the treasury PDA ATA.
**Fail:** signer privilege, token ownership, ABI/account order, program deployment, or CPI error remains unresolved.

### 13.3 Gate 2 — voucher settlement and refund

- [ ] Use agent key as `authorized_signer`.
- [ ] Agent creates valid 50-byte voucher for cumulative 25 USDC (base units; use correct mint decimals).
- [ ] Confirm invalid signature is rejected by Ed25519 precompile / Payment Channels.
- [ ] Confirm expired voucher is rejected when expiry is used.
- [ ] Vendor/payee signs `settleAndSeal` and includes the preceding Ed25519 voucher instruction.
- [ ] Call `distribute` with canonical distribution preimage and exact required account list.
- [ ] With 70 deposited and 25 settled, verify 25 reaches vendor and 45 returns to treasury.
- [ ] Verify terminal channel account/escrow state and rent handling match upstream lifecycle.

### 13.4 Gate 3 — concurrent shared treasury

- [ ] Fund treasury with 100 test USDC.
- [ ] Launch two independent signed `open_agent_channel` transactions for 70 each, submitted concurrently.
- [ ] Exactly one may succeed; the other must fail due to actual insufficient treasury collateral / policy failure.
- [ ] Confirm treasury holds 30 and only one 70 channel exists.
- [ ] Retry same request ID and confirm it cannot create a second channel/debit.
- [ ] Retry failed request with a new request ID while only 30 is available and confirm rejection.
- [ ] After 25 usage settles and 45 is refunded, confirm 75 available.
- [ ] Open a 60 channel successfully, leaving 15.

Important: the failure may surface as a downstream token-program insufficient-funds error. Map it to a clear SDK message without falsifying the actual on-chain error.

### 13.5 Gate 4 — security / policy

- [ ] Unregistered agent cannot open.
- [ ] Revoked agent cannot open a new channel.
- [ ] Agent above its per-channel cap cannot open.
- [ ] Non-allowlisted vendor cannot receive a channel.
- [ ] Wrong mint/token program rejected.
- [ ] Wrong Payment Channels program ID rejected.
- [ ] Replayed request ID rejected.
- [ ] Agent cannot sign as treasury payer or withdraw unrelated treasury tokens.
- [ ] Rent payer cannot move treasury USDC outside Quoranta policy.
- [ ] Quoranta upgrade authority and admin withdrawal controls documented.
- [ ] Existing channel after agent revocation remains subject to its own close lifecycle; UI makes this explicit.

### 13.6 Gate 5 — full demo E2E

- [ ] Three agent processes have distinct identities.
- [ ] Demo vendor performs actual service delivery only after validating a real open channel / voucher.
- [ ] All balances derive from chain state.
- [ ] Explorer links point to actual transactions.
- [ ] Replay and revoke are visible.
- [ ] Demo can be reset and repeated from a script.

---

## 14. Demo story and script

### 14.1 Core story

An organisation wants a research workflow to act autonomously. It registers Research, Verification and Analysis agents and funds one treasury with 100 test USDC. The agents can purchase paid services but cannot access treasury keys. Every channel is authorised by Quoranta and backed by actual on-chain collateral.

### 14.2 Recommended 2:30-minute demo

**0:00–0:20 — Establish the product**

Show one treasury with 100 test USDC, three agent identities and one approved vendor. Say: “We give agents purchasing authority without giving them the organisation's treasury keys.”

**0:20–0:55 — Simultaneous competition**

Launch two separate agent processes. Both request 70 from the same treasury at nearly the same time. Show one real channel opening and the other rejected. Show the transaction in Explorer and the treasury balance of 30.

**0:55–1:30 — Actual service usage**

The successful agent calls the demo vendor's paid service five times at 5 units each. It signs cumulative vouchers. The vendor validates those vouchers and provides the result.

**1:30–1:55 — Settlement and collateral recovery**

Vendor submits the final agent-signed voucher through `settleAndSeal`, then calls `distribute`. Show 25 paid and 45 returned. Treasury available is now 75.

**1:55–2:15 — New purchasing authority**

The third agent requests 60 and successfully opens a channel. Treasury available becomes 15.

**2:15–2:30 — Governance and close**

Replay a request ID and revoke an agent; show both new channel attempts rejected. State honestly that an already-open channel follows Payment Channels' close/grace-period lifecycle.

### 14.3 Demo rules

- The demo test mint must be labelled as such.
- No mocked channel states presented as on-chain.
- No fake vendor settlement.
- Use separate agent keypairs/processes.
- Show at least one real transaction signature and actual channel account.
- Do not claim a production vendor integration; identify the test vendor.
- Under three minutes if the official rule requires it; reconfirm official cutoff, video limit and judging criteria in the portal.

---

## 15. Execution plan

### Phase 0 — lock and inspect (first 30–60 minutes)

1. Verify official hackathon cutoff, tracks and submission instructions.
2. Clone and pin upstream Payment Channels commit.
3. Verify program availability on localnet/devnet.
4. Generate the minimal Quoranta repository / workspace.

### Phase 1 — CPI spike (time-boxed; first engineering gate)

1. Build `init_treasury` and test-mint funding.
2. Build only the CPI wrapper for `open`.
3. Pass exact account roles in order.
4. Verify PDA signature and actual token debit.
5. Record the successful transaction / test result.

**Stop rule:** if the CPI cannot be made to work within the agreed short timebox (suggested 3–6 hours depending on toolchain), do not build the dashboard. Diagnose once against upstream source and generated clients. If blocked by an upstream ABI or cluster deployment issue, test a local pinned upstream build. If no safe path remains, invoke the fallback decision in Section 18.

### Phase 2 — financial lifecycle

1. Add request receipt PDA / idempotency.
2. Add agent registration, per-agent cap and vendor allowlist.
3. Add voucher-signing helper.
4. Complete `settleAndSeal` + `distribute` refund.
5. Add forced-close wrapper only after the happy path works.

### Phase 3 — independent agents and vendor

1. Agent A and B with separate keys/processes.
2. Vendor endpoint with its own payee key.
3. Run race test.
4. Run five-call usage flow and voucher settlement.
5. Run replay / revoke tests.

### Phase 4 — UI / Supabase

1. Add Supabase auth only if needed for the operator console.
2. Add chain event/account indexer.
3. Build console from chain projections.
4. Add Explorer links, loading, error and confirmation states.
5. Polish demo mode reset and visual transition sequence.

### Phase 5 — submission

1. Run full E2E tests from a clean devnet/localnet state.
2. Check all transaction links and environment labels.
3. Record under the official time limit.
4. Submit before the actual portal cutoff (verify exact timezone).
5. Pin the final commit and publish a README with setup, architecture, limitations and demo steps.

---

## 16. Fallback if CPI is blocked

Do not immediately start building another product. Diagnose the failure and classify it:

1. **Wrong accounts / ABI mismatch:** use the exact current upstream generated Rust client or source account order.
2. **Program missing on local/devnet:** build and deploy the pinned upstream program to local validator/devnet if permitted; do not silently point to mainnet.
3. **PDA signer privilege failure:** verify Quoranta owns the treasury PDA and `invoke_signed` seeds and bump are correct.
4. **Token account authority mismatch:** verify the treasury ATA is derived for the PDA, configured mint and exact token program.
5. **Rent payer failure:** use a separate normal signer keypair for rent payer; it does not need authority over USDC.
6. **CPI infeasible under actual deployed code:** stop and select the fallback.

Fallback priority:

- First fallback: build the controller using the exact Payment Channels supported open/client flow with a dedicated controlled payer keypair only if you can still preserve the truthful shared-collateral / policy benefit. Clearly disclose that it is custodial or broker-controlled and reduce the product claims.
- Second fallback: narrow to a Payment Channels lifecycle observability/reconciliation/recovery console with real settlement events. This is less differentiated and should not be represented as the same Quoranta promise.
- Do not quietly replace the on-chain financial authority with a Supabase balance and keep the same marketing claims.

---

## 17. Known risks and product boundaries

| Risk | Consequence | Mitigation / truthful claim |
|---|---|---|
| CPI account ABI changes | `open` or close CPI fails | Pin upstream commit; exact account tests; track version. |
| Payment Channels program absent on target cluster | Cannot test on chosen cluster | Build/deploy pinned source locally or choose supported cluster explicitly. |
| Agent key compromised | Attacker can sign vouchers up to that active channel's deposit | Per-channel cap, short expiry, isolated agent keys, revoke new channels; disclose active-channel exposure. |
| Vendor refuses to cooperate | Channel may remain locked until forced-close grace period passes | Quoranta treasury PDA invokes `requestClose`; permissionless seal after grace; distribute/refund. |
| Vendor signs valid voucher for service not delivered | Payment can settle within the channel ceiling | Quoranta does not prove service quality. A later product may add task receipts / dispute mechanisms. |
| Agent bypasses Quoranta | Spending outside controlled treasury/routes is not governed | Explicitly state Quoranta only controls funds and services routed through it. |
| Program upgrade authority compromised | Attacker could alter controller logic | Use multisig / controlled authority; document upgrade policy; do not claim trustlessness if upgrade key is held by one operator. |
| USDC freeze authority / token issuer controls | Escrow ATA could be frozen | Disclose mint trust model; use test mint for demo and confirm production mint behavior. |
| Wrong settlement accounting | UI may show incorrect spent/available values | Decode channel fields and confirmed transaction results; use upstream accounting docs. |
| RPC stale state | SDK may display old balance / retry badly | On-chain transaction final result is authoritative; use reliable RPC and idempotent request. |
| Demo network failure | Live flow can fail during judging | Have repeatable localnet backup and captured proof, but label localnet as localnet. Never fake a devnet result. |

---

## 18. GO / NO-GO conditions

### GO — continue full Quoranta Core if all are true

- Treasury PDA can successfully invoke Payment Channels `open` as payer.
- Actual test tokens move from the treasury ATA into the channel escrow.
- Correct agent key is stored as `authorized_signer` and can produce a voucher accepted by the channel.
- Vendor can settle and refund unused funds through the documented lifecycle.
- Two concurrent channel opens cannot collectively debit more than treasury has.
- Duplicate request ID is rejected.
- The remaining time supports two independent agents, a vendor endpoint and a reliable demo.

### NO-GO / narrow fallback if any are true

- CPI cannot be made safe against the actual deployed/pinned program.
- The implementation requires trusting a backend to move the funds but still claims non-custodial on-chain enforcement.
- Channel settlement/refund cannot be demonstrated.
- The product becomes a generic wallet approval dashboard.
- The only way to finish is to fake the real financial path.

---

## 19. Next-agent start checklist

When you open this handover in a new conversation, do not ask the user what Quoranta is. Read this document and act.

1. Ask for or inspect the actual repo path/URL if one has been created. Do not assume this blueprint is already implemented.
2. Inspect the current repository state and report the actual branch, commit, uncommitted changes, installed tool versions and tests.
3. Compare implementation against Sections 4, 8 and 13.
4. If no repo exists, scaffold only the workspace and CPI spike, not every app at once.
5. Start with `TECHNICAL_SPIKE.md`; run the smallest proof.
6. Batch related commands into a single PowerShell script where practical. Explain what the script changes and expected output before providing it.
7. After each build gate, update `docs/BUILD_PLAN.md` and this document's implementation-status table with evidence, not optimism.
8. Do not ask the user to repeat information already in this handover.

### Implementation status (update this table as work progresses)

| Work item | Status at handover | Evidence required to mark complete |
|---|---|---|
| Product direction | DECIDED | This document; only revisit if hard technical/market evidence changes it |
| Upstream commit pin | NOT STARTED / VERIFY | Commit SHA recorded in repository |
| Target cluster deployment | NOT VERIFIED | Program ID confirmed at target cluster |
| Quoranta repo scaffold | NOT CREATED / NOT PROVIDED | Actual repo tree and commit |
| Treasury PDA init | NOT IMPLEMENTED | Passing program test |
| Payment Channels `open` CPI | NOT IMPLEMENTED / UNVERIFIED | Confirmed localnet/devnet tx and balance delta |
| Agent policy | NOT IMPLEMENTED | Passing policy tests |
| Request idempotency | NOT IMPLEMENTED | Duplicate request test |
| Voucher signing | NOT IMPLEMENTED | Valid Ed25519 voucher accepted; invalid/replay rejected |
| `settleAndSeal` + `distribute` | NOT IMPLEMENTED | Vendor paid and unused funds refunded on chain |
| Concurrent $70 / $70 test | NOT IMPLEMENTED | Exactly one succeeds against $100 |
| Demo vendor | NOT IMPLEMENTED | Real gated service delivery |
| Agent SDK | NOT IMPLEMENTED | Independent agent scripts use SDK |
| MCP integration | DEFERRED | Only add after SDK works |
| Console | DEFERRED | Chain-derived status and transaction links |
| Supabase | DEFERRED / OPTIONAL | Used only for auth/projection, not balance authority |
| Final demo / submission | NOT STARTED | Reproducible recording and official portal confirmation |

---

## 20. Primary references

All technical references below were checked on 27 November 2026. Upstream documents are living documents; pin and re-check before implementation.

1. Solana Foundation Payment Channels repository / README: <https://github.com/solana-foundation/payment-channels>
   - Mainnet program ID, channel rationale and lifecycle, `open`, signed vouchers, settlement, refund and rent recovery.
2. Payment Channels instruction reference (currently marked Draft): <https://github.com/solana-foundation/payment-channels/blob/main/docs/003-program-instructions.md>
   - Exact `open` account order, instruction data, lifecycle instruction account roles.
3. Payment Channels state machine (currently marked Draft): <https://github.com/solana-foundation/payment-channels/blob/main/docs/001-payment-channel-state-machine.md>
   - Channel fields, seeds, voucher wire format, settlement rules, canonical distribution preimage and recovery.
4. Solana CPI documentation: <https://solana.com/docs/core/cpi>
   - `invoke`, `invoke_signed`, account privilege propagation, validation and limits.
5. Solana PDA documentation: <https://solana.com/docs/core/pda/pda-accounts>
   - PDA derivation and signing authority.
6. Solana agentic payments overview: <https://solana.com/docs/payments/agentic-payments>
   - Distinguishes MPP and x402 flow and supported payment patterns.
7. Solana x402 V2 documentation: <https://solana.com/docs/payments/agentic-payments/x402>
   - HTTP V2 protocol roles, headers, networks, supported schemes and compatibility caveats.
8. Solana MPP documentation: <https://solana.com/docs/payments/agentic-payments/mpp>
   - Session channels, voucher flow and production verification.

### Research and competition notes

The independent reports from 27 November 2026 disagreed on market whitespace and realistic build scores. Their common decision was to reject the generic treasury dashboard and investigate a narrower shared-collateral Payment Channels controller. Treat competitor claims (PocketMon, Tandem, PHION, Apodect, Pact, Coinbase, AWS) as leads to re-verify, not as immutable facts. The strongest current product differentiation hypothesis is the combination of registered agent mandates + treasury PDA as payer + shared collateral funding vendor-specific Payment Channels + metered settlement/refund.

---

## Final product decision

**Build Quoranta Core: the policy-enforced financial-authority layer for autonomous agents, starting with one shared USDC treasury and Solana Payment Channels.**

The first milestone is not a beautiful dashboard. It is proof that an agent can request a vendor channel, Quoranta's treasury PDA funds it through CPI, the agent signs usage vouchers, the vendor is paid for actual usage, unused collateral returns, and another agent cannot overdraw the shared pool.

If that end-to-end proof works, polish the SDK, agent workflow and console around it. If it does not, make the fallback explicit and change the product claims accordingly.
