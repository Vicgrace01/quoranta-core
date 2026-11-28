# Quoranta engineering instructions

## Mission

Build Quoranta Core as a complete, testable application: policy-enforced shared-collateral purchasing authority for autonomous agents on Solana.

## Non-negotiable rules

1. Never claim a feature works without implementation and a passing test.
2. Never present mocked balances, fabricated transaction signatures, or fake settlement as real.
3. Derive financial truth from confirmed on-chain account and transaction state.
4. Use integer base units / BigInt for token amounts. Never use floating point for money.
5. Keep secrets and private keys out of the repository, frontend bundles, logs, and screenshots.
6. Pin the Payment Channels upstream commit. Verify its source, generated clients, ABI and deployment before writing CPI code.
7. The Payment Channels roles are distinct:
   - payer: Quoranta treasury PDA
   - payer token account: treasury PDA's canonical token account
   - rent payer: separate signer
   - authorized_signer: agent Ed25519 key that signs usage vouchers
   - payee: vendor
8. `open` account ordering is strict. Build the CPI from pinned source/generated clients; do not guess.
9. Revocation blocks new channel creation. It does not instantly recover funds in an already-open channel.
10. Do not claim universal x402/MPP support until the complete adapter flow is tested.
11. Do not add unnecessary dependencies, chains, integrations, or abstractions.
12. Stop and report when a technical gate fails. Do not conceal a failure with a mock.

## Architecture boundaries

- On-chain program: treasury authority, agent policies, vendor policy, channel opening CPI, request replay protection, pause/revocation and close controls.
- Agent SDK: authenticated request construction, mandate interaction, channel lifecycle helpers, voucher signing and typed errors.
- Vendor adapter: controlled payment challenge, voucher verification, delivery and settlement interaction.
- Indexer: chain-derived events and account projections; never a financial source of truth.
- Console: policy administration, treasury/channel visibility, agent management and audit trail.
- Supabase: identity, membership, metadata, event indexing and realtime delivery only. It is not the authoritative balance ledger.

## Design direction

Build a premium financial infrastructure console, not a generic SaaS template.

- Clear visual hierarchy; show available, escrowed and settled funds first.
- Group related values and actions into coherent regions.
- Use progressive disclosure for technical account details.
- Make the next meaningful action obvious.
- Show progress in multi-step setup, channel opening and settlement.
- Prefer recognition and safe defaults over requiring users to remember identifiers.
- Make blocked/failed states visually distinct and explain how to recover.
- Keep animations purposeful, performant and respectful of reduced-motion preferences.
- Ensure responsive layouts, keyboard access, contrast and readable tables.
- Never use design polish to imply a transaction succeeded before confirmation.

## Definition of done

A feature is complete only when:
- the implementation exists;
- the happy path works;
- invalid input and permission failures are tested;
- failure/retry behavior is safe;
- state is observable;
- lint, typecheck and relevant tests pass;
- documentation reflects actual behavior.