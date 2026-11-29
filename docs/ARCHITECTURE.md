# Architecture

## Design boundary

Quoranta separates an agent's ability to reason about a purchase from the authority to move treasury funds.

- **Agent layer:** interprets the task, researches suppliers and proposes a purchase.
- **Procurement layer:** captures source-grounded facts and preserves evidence for later retrieval.
- **Policy layer:** reads owner-defined treasury, agent and vendor authority from Solana.
- **Settlement layer:** uses Payment Channels for bounded collateral and metered settlement.
- **Projection layer:** stores searchable evidence and application state, but is not the source of truth for funds.

## Trust boundaries

```mermaid
flowchart LR
    subgraph Untrusted[Untrusted inputs]
      TASK[User task]
      WEB[Supplier pages]
      MODEL[Model output]
    end
    subgraph Offchain[Off-chain services]
      AGENT[Agent runtime]
      API[Procurement API]
      STORE[(Private Supabase storage)]
      VECTOR[(pgvector memory)]
    end
    subgraph Onchain[Solana authority boundary]
      CTRL[Quoranta controller]
      TREASURY[Treasury and policy accounts]
      CHANNEL[Payment Channels escrow]
    end
    TASK --> AGENT
    WEB --> API
    API --> STORE
    API --> VECTOR
    STORE --> API
    VECTOR --> API
    API --> AGENT
    MODEL --> AGENT
    AGENT --> CTRL
    CTRL --> TREASURY
    CTRL --> CHANNEL
```

Retrieved web content and model responses are untrusted. A source page cannot approve a wallet, change a treasury policy or authorise a transfer.

## Procurement evidence

1. The procurement API searches and scrapes provider pages through Firecrawl.
2. Structured extraction is checked against retrieved page text. Deterministic extraction is a fallback for supported rate patterns.
3. Source artifacts are stored in a private Supabase Storage bucket using content hashes.
4. Gemini Embedding 2 creates 768-dimensional embeddings for semantic retrieval.
5. Postgres/pgvector returns relevant prior evidence. Retrieval verifies the stored source artifact and hashes before use.
6. Historical evidence is a research aid, not a quote. The agent must evaluate current source pages before selecting a supplier or preparing payment.

The procurement API's protected routes require a bearer token. The health endpoint is intentionally separate from procurement operations.

## Payment authority and lifecycle

1. The owner configures treasury policy and approved vendor identities.
2. The agent reads the current treasury, agent and vendor state.
3. The runtime validates the requested amount and evidence before payment preparation.
4. The execution tool is sequenced separately from preparation.
5. The Anchor controller checks account relationships and policy before invoking the Payment Channels flow.
6. Channel settlement distributes the verified cumulative usage amount and returns unused collateral according to the channel lifecycle.

The mobile app and off-chain database are clients/projections. They do not independently establish that funds were escrowed or settled.

## Repository components

- `programs/quoranta-controller`: on-chain policy and channel integration.
- `packages/quoranta-sdk`: client-side account derivation and channel/voucher helpers.
- `services/agent-runtime`: Gemini orchestration, tool handlers, sequencing and HTTP authentication.
- `tools/procurement-api`: Firecrawl integration, extraction, API authentication and semantic-memory adapter.
- `supabase/migrations`: schema, private evidence storage and retrieval functions.
- `apps/mobile`: Expo application.
- `scripts` and `tests`: local demo and protocol/SDK tests.

## Financial data rules

- Solana account and confirmed transaction state are authoritative for on-chain balances, escrow and settlement.
- Supabase records and app state are not authoritative for token custody or settlement.
- Token arithmetic uses integer base units. Do not use floating-point token amounts for authorization or accounting.
- An opened channel is escrow, not vendor payment or proof of delivery.
