# Quoranta

**Financial authority infrastructure for autonomous agents.**

Quoranta connects AI procurement research to owner-controlled Solana treasury policies and bounded usage-based settlement.

## Workflow

1. Discover suppliers using Firecrawl.
2. Retain source-backed evidence in private Supabase storage.
3. Retrieve historical evidence with Gemini Embedding 2 and pgvector.
4. Inspect treasury, agent, and vendor authority on Solana.
5. Prepare bounded Payment Channels funding.
6. Settle vendor-signed usage and refund unused collateral.

**The model proposes actions. The financial authority system decides whether they are permitted.**

## Stack

- Solana, Anchor and Payment Channels
- Gemini agent runtime
- Firecrawl procurement research
- Supabase and pgvector semantic memory
- Expo / React Native mobile app
- TypeScript, Rust and Node.js

## Verification

Recorded passing tests: 65 Node.js tests and 2 Rust library unit tests. Mobile TypeScript and lint checks pass.

The local synthetic Surfpool payment lifecycle is documented. The latest full Rust CPI test still requires `PAYMENT_CHANNELS_SO`.

## Documentation

[Technical Report and Product Documentation](docs/reports/Quoranta_Technical_Report_and_Product_Documentation.docx)

## Status

Working prototype. No mainnet deployment, independent security audit, commercial purchase, or production release is claimed.

Never commit local environment files, wallet keys, or API credentials.
