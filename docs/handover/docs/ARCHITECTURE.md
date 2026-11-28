# Quoranta Core — Architecture Notes

This document is a condensed architecture companion to [`PROJECT_HANDOVER.md`](PROJECT_HANDOVER.md). It is a proposal, not an implementation report.

## 1. System context

```mermaid
flowchart LR
  O[Organisation owner] --> UI[Operator console]
  UI --> Q[Quoranta controller program]
  A1[Agent A + key] --> SDK[Quoranta SDK]
  A2[Agent B + key] --> SDK
  A3[Agent C + key] --> SDK
  SDK --> Q
  Q -->|PDA-signed CPI open| PC[Solana Payment Channels]
  PC --> E1[Channel PDA + escrow ATA A]
  PC --> E2[Channel PDA + escrow ATA B]
  A1 -->|Ed25519 cumulative vouchers| V[Vendor API / payee]
  A2 -->|Ed25519 cumulative vouchers| V
  V -->|verify / settleAndSeal / distribute| PC
  PC -->|unused collateral refund| T[Treasury PDA + USDC ATA]
  Q --> IDX[Indexer]
  PC --> IDX
  IDX --> SB[(Supabase projection)]
  SB --> UI
```

## 2. Trust boundaries

- Treasury PDA: only Quoranta's program can sign for it; agents never receive treasury signing keys.
- Agent key: signs the outer Quoranta request and off-chain usage vouchers. A compromised agent key can authorise usage up to its active channel deposit but cannot withdraw other treasury funds.
- Rent payer / transaction fee payer: funds SOL rent and outer transaction fees. It is not the USDC payer and must not be granted token authority.
- Vendor/payee key: identifies the payment recipient and signs cooperative `settleAndSeal`; it is not the voucher signer.
- Payment Channels program: handles the channel escrow and settlement state machine. Quoranta must pin and verify the program ID.
- Supabase: operational identity and event projection only. Compromise of Supabase must not create authority to move treasury USDC.

## 3. Happy-path sequence

```mermaid
sequenceDiagram
  participant Agent
  participant SDK
  participant Quoranta as Quoranta Program
  participant PC as Payment Channels
  participant Vendor
  participant Indexer

  Agent->>Vendor: Request paid resource
  Vendor-->>Agent: Payment / channel challenge
  Agent->>SDK: Request channel (amount, vendor, request ID)
  SDK->>Quoranta: Signed outer open_agent_channel tx + rent payer
  Quoranta->>Quoranta: Validate agent, vendor, mint, cap, pause, request ID
  Quoranta->>PC: CPI open (Treasury PDA signs as payer)
  PC->>PC: Transfer deposit from treasury ATA to channel escrow ATA
  PC-->>Quoranta: Channel PDA created
  Quoranta-->>SDK: Channel address + tx signature
  SDK-->>Agent: Channel credential
  Agent->>Vendor: Channel credential + resource request
  Vendor->>PC: Verify channel state and identity binding
  Vendor-->>Agent: Deliver metered resource
  Agent->>Agent: Sign cumulative Ed25519 voucher
  Agent-->>Vendor: Signed voucher
  Vendor->>PC: Ed25519 precompile + settleAndSeal (payee signs)
  Vendor->>PC: distribute (permissionless)
  PC->>PC: Pay vendor and refund unused collateral to treasury
  Indexer->>PC: Read confirmed channel / transaction state
  Indexer-->>SDK: Indexed status projection
```

## 4. Concurrency sequence

Two `open_agent_channel` transactions use the same writable treasury token account. The source account is debited by the Payment Channels token transfer during each CPI. If the first 70 transfer succeeds from 100, the next transaction must be evaluated against only 30 remaining and fail. Do not rely on local SDK balance checks for correctness; the actual token transfer is the enforcement boundary.

```mermaid
sequenceDiagram
  participant A as Agent A ($70)
  participant B as Agent B ($70)
  participant Q as Quoranta
  participant PC as Payment Channels / Token Program

  par Concurrent submission
    A->>Q: open request A
    B->>Q: open request B
  end
  Q->>PC: CPI open A (debit shared ATA)
  PC-->>Q: success; treasury 100 -> 30
  Q->>PC: CPI open B (debit same shared ATA)
  PC-->>Q: insufficient funds; transaction rolls back
  Q-->>A: Channel opened
  Q-->>B: Channel rejected
```

## 5. On-chain PDAs

Proposed seeds:

| Account | Seeds | Purpose |
|---|---|---|
| Treasury | `treasury`, owner, 32-byte treasury ID | Treasury authority and policy root |
| Agent policy | `agent`, treasury PDA, agent pubkey | Agent activation and per-channel cap |
| Vendor policy | `vendor`, treasury PDA, vendor pubkey | Approved payee list |
| Request receipt | `request`, treasury PDA, agent pubkey, 32-byte request hash | Idempotency and channel lookup |

The official Payment Channels channel PDA is not derived by Quoranta. It uses its own seeds including payer, payee, mint, authorized signer, salt and open slot. Always use the upstream client/derivation algorithm.

## 6. Channel roles

- Payment Channels `payer`: Quoranta treasury PDA.
- `payer_token_account`: canonical ATA of treasury PDA for the configured mint/token program.
- `rent_payer`: a separate ordinary signer for rent/transaction cost in the MVP.
- `payee`: vendor's on-curve key.
- `authorized_signer`: registered agent Ed25519 key; signs cumulative vouchers.

Do not invert `payee` and `authorized_signer`.

## 7. Payment Channels `open` accounts (current upstream instruction reference)

The current instruction reference specifies 14 accounts and rejects extra/missing accounts:

1. payer (signer, writable)
2. rent_payer (signer, writable)
3. payee
4. mint
5. authorized_signer
6. channel PDA (writable)
7. payer token account (writable)
8. channel escrow token account (writable)
9. token program
10. system program
11. rent sysvar
12. associated token program
13. event authority PDA
14. Payment Channels self-program account

Pin the upstream commit and build the CPI account array exactly. The docs are marked draft, so compare docs against source handlers and generated clients.

## 8. Lifecycle / status

```mermaid
stateDiagram-v2
  [*] --> OPEN: open
  OPEN --> OPEN: settle / topUp / distribute partial
  OPEN --> SEALED: settleAndSeal
  OPEN --> CLOSING: requestClose
  CLOSING --> SEALED: settleAndSeal before grace / seal after grace
  SEALED --> DISTRIBUTED: distribute (if open-slot window not elapsed)
  SEALED --> [*]: distribute (fast close path)
  DISTRIBUTED --> [*]: reclaim after window
```

`revoke_agent` in Quoranta blocks new channel creation. It does not instantly move funds out of an already-open Payment Channel. Treasury PDA can invoke `requestClose` via CPI; after grace, `seal` and `distribute` recover unused funds.

## 9. Accounting model

- Treasury available = actual token balance of the treasury ATA.
- Channel deposit = committed channel ceiling.
- Channel settled = cumulative voucher authorisation watermark.
- Channel payout watermark = cumulative amount already accounted/distributed to the payee/recipients.
- Remaining channel escrow/accounted funds must be derived from upstream channel fields and lifecycle; do not infer solely from raw escrow ATA balance because the upstream program accepts prefunding and maintains its own accounting fields.
- Total paid is based on confirmed distribution events / transaction effects, not merely `settled`.

## 10. Upstream references

- [Payment Channels repository](https://github.com/solana-foundation/payment-channels)
- [Payment Channels instructions](https://github.com/solana-foundation/payment-channels/blob/main/docs/003-program-instructions.md)
- [Payment Channels state machine](https://github.com/solana-foundation/payment-channels/blob/main/docs/001-payment-channel-state-machine.md)
- [Solana CPI](https://solana.com/docs/core/cpi)
- [Solana PDA accounts](https://solana.com/docs/core/pda/pda-accounts)
- [MPP on Solana](https://solana.com/docs/payments/agentic-payments/mpp)
- [x402 on Solana](https://solana.com/docs/payments/agentic-payments/x402)
