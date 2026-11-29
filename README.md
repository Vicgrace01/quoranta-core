 <div align="center">

<img src="assets/brand/quoranta-social-preview.png" alt="Quoranta — Autonomous Financial Infrastructure" width="100%" />

# QUORANTA

### AUTONOMOUS FINANCIAL INFRASTRUCTURE

**The financial control plane for autonomous agents.**

Quoranta is building the infrastructure that allows autonomous agents to interact with financial systems under explicit, programmable authority.

It connects agent intelligence, procurement evidence, owner-defined financial policies, and verifiable settlement — with Solana as the on-chain authority layer.

**Agents can make decisions. They should not receive unrestricted financial authority.**

[Architecture](docs/ARCHITECTURE.md) · [Development](docs/DEVELOPMENT.md) · [Testing](docs/TESTING.md) · [Implementation Status](docs/STATUS.md) · [Demo Video Guide](docs/DEMO_VIDEO.md) · [Watch Demo on YouTube](https://youtube.com/shorts/aO43p_Vq4vY)

</div>

---

## 01 — The next generation of software needs a financial control layer

Software is moving from systems that respond to instructions toward agents that independently perform tasks.

An autonomous agent may eventually be able to:

- Identify a business need.
- Research and compare service providers.
- Evaluate available offers.
- Select a supplier.
- Request or prepare funding.
- Execute a transaction.
- Verify service delivery.
- Reconcile the amount spent.

But there is a fundamental infrastructure problem.

**What prevents an autonomous agent from spending more than its owner intended?**

Giving an agent a private key is not a financial policy. Giving it access to a wallet is not a spending-control architecture. Asking a language model to behave responsibly is not an enforceable authorization mechanism.

Autonomous financial activity needs boundaries that exist independently of the model making the recommendation.

That is the infrastructure problem Quoranta is designed to address.

## 02 — Introducing Quoranta

Quoranta is an autonomous financial infrastructure project focused on the relationship between agent intelligence and financial authority.

Its architecture separates four responsibilities:

| Infrastructure layer | Purpose |
|---|---|
| Intelligence | Understands tasks, researches options, and proposes actions |
| Evidence | Preserves source-backed information used to support decisions |
| Authority | Enforces owner-defined permissions and financial constraints |
| Settlement | Provides a controlled path for funds to move according to agreed conditions |

The central design principle is simple:

> **Intelligence proposes. Policy authorizes. Settlement executes. Evidence explains.**

Quoranta's first application is autonomous procurement: allowing an agent to research suppliers and prepare bounded financial transactions without handing it unrestricted control of the treasury.

The longer-term vision is a reusable financial authority layer for autonomous software.

## 03 — The Quoranta model

Quoranta is not intended to be another AI chatbot, supplier directory, or wallet interface.

It is designed around a separation of concerns.

### Agent intelligence is not financial authority

An AI model can recommend a supplier, estimate a budget, or prepare a transaction. Those recommendations do not automatically authorize expenditure.

### Evidence is not financial truth

Supplier information and procurement artifacts support decisions. They are stored and retrieved independently of the on-chain financial authority.

### A wallet is not a complete control system

A treasury requires explicit ownership, agent permissions, vendor controls, and enforceable spending boundaries.

### Payment should reflect authorized usage

The settlement model explores collateralized, usage-based payments instead of assuming that every task should be funded as an unrestricted upfront transfer.

## 04 — Architecture

Quoranta combines off-chain intelligence and evidence services with on-chain financial controls.

```mermaid
flowchart TB
    subgraph INTELLIGENCE["INTELLIGENCE PLANE"]
        A["Autonomous Agent"]
        B["Task Interpretation"]
        C["Supplier Discovery"]
        D["Provider Evaluation"]
        A --> B --> C --> D
    end

    subgraph EVIDENCE["EVIDENCE PLANE"]
        E["Source Collection"]
        F["Structured Evidence"]
        G["Private Artifact Storage"]
        H["Semantic Retrieval"]
        E --> F --> G
        F --> H
    end

    subgraph AUTHORITY["FINANCIAL AUTHORITY — SOLANA"]
        I["Treasury Owner"]
        J["Quoranta Controller"]
        K["Agent Spending Policy"]
        L["Vendor Authorization"]
        I --> J
        J --> K
        J --> L
    end

    subgraph SETTLEMENT["SETTLEMENT PLANE"]
        M["Payment Channel"]
        N["Usage Voucher"]
        O["Distribution"]
        P["Unused Collateral Refund"]
        M --> N --> O
        N --> P
    end

    D <--> H
    D --> J
    K --> M
    L --> M

    style AUTHORITY fill:#102B32,stroke:#14B8A6,color:#FFFFFF
    style SETTLEMENT fill:#172638,stroke:#14B8A6,color:#FFFFFF
```

*The controller is deployed on Devnet. Full external CPI and public end-to-end settlement validation remain separate release gates.*

### Off-chain infrastructure

The off-chain layer handles work that benefits from flexible computation:

- Agent orchestration and tool execution.
- Supplier discovery and information extraction.
- Evidence normalization and content hashing.
- Private artifact storage.
- Embedding generation and semantic retrieval.
- Authenticated service communication.

### On-chain infrastructure

The Solana controller is intended to enforce financial authority through program-controlled state and instruction validation.

The on-chain layer is the authority for financial policy and settlement state, not the AI model or an off-chain database.

### System boundaries

| Component | Authority |
|---|---|
| Gemini | Model reasoning and tool selection |
| Firecrawl | External supplier research |
| Supabase | Evidence storage, retrieval and application data |
| Agent runtime | Orchestration and execution safeguards |
| Solana controller | On-chain treasury and policy enforcement |
| Payment Channels | Intended collateralized settlement mechanism |

## 05 — The procurement lifecycle

Procurement is the first practical use case through which Quoranta explores autonomous financial authority.

**01. Understand the task**

An agent receives a procurement requirement, constraints, and a spending objective.

**02. Discover providers**

The procurement intelligence layer searches for suppliers and collects relevant information.

**03. Establish evidence**

Retrieved source material is structured, hashed, stored privately, and made available for future retrieval.

**04. Evaluate the offer**

The agent assesses provider information against the task requirements.

**05. Inspect authority**

The runtime checks the relevant treasury policy, agent permissions, and vendor approval status.

**06. Prepare funding**

A transaction is prepared within the permitted financial boundaries.

**07. Settle authorized usage**

The intended settlement flow uses a payment channel and vendor-signed cumulative usage voucher to determine payable usage and any unused collateral refund.

The architecture aims to make the complete financial lifecycle inspectable rather than relying on an opaque model decision.

## 06 — The protocol foundation

The Quoranta controller is an Anchor-based Solana program.

Its current instruction foundation includes:

- Treasury initialization.
- Agent registration.
- Agent spending-policy configuration.
- Vendor authorization and status management.
- Treasury pause controls.
- Agent payment-channel opening through CPI.
- Owner-requested channel closure for recovery.

**Controller program address**

```text
FDzTkSUmjAkAnwxXJZ6kTfkE2mrDHdHZjPao9Q7aargK
```

The controller was deployed and verified as executable on Solana Devnet on 29 November 2026. This is a Devnet deployment, not a mainnet release or an independent security audit. Full end-to-end Payment Channels CPI validation remains a separate release gate.

Deployment transaction: `whR8PpGPZk1EcLNFcBHAP6LZcxmQZPR3DXG7kTBtS5YWs87gwghjZLSD83NVZqM9q4oviUvQvkZCefnHpNnQEko`.

## 07 — Evidence and procurement memory

Autonomous financial decisions need more than model-generated explanations.

Quoranta's procurement infrastructure is designed to preserve the underlying source material that supports supplier evaluation.

The evidence pipeline combines:

- Firecrawl-based supplier discovery and extraction.
- Structured procurement records.
- Content-addressed source artifacts.
- Private Supabase Storage.
- SHA-256 integrity checks.
- Gemini Embedding 2.
- PostgreSQL and pgvector semantic retrieval.
- Authenticated procurement API access.

The intended result is an evidence layer that can support repeatable procurement decisions and preserve the relationship between extracted information and its original source.

Supabase is an evidence and application-data layer. It is not the source of truth for on-chain treasury balances or financial authorization.

## 08 — Implementation maturity

Quoranta is an actively developed working prototype. The following table distinguishes existing foundations from intended capabilities.

| Capability | Current maturity |
|---|---|
| Agent runtime and tool orchestration | Implemented foundation |
| Supplier discovery and extraction | Implemented foundation |
| Private procurement evidence storage | Implemented foundation |
| Semantic procurement memory | Implemented foundation |
| Authenticated procurement API | Implemented foundation |
| Solana treasury controller | Implemented foundation |
| Owner, agent and vendor policy controls | Implemented foundation |
| Local synthetic payment lifecycle | Demonstrated |
| Full Payment Channels CPI validation | Incomplete |
| Reproducible full-system deployment | In progress |
| Production security audit | Not completed |
| Production mainnet operation | Not established |

### Local settlement demonstration

A synthetic local Surfpool execution exercised the following accounting lifecycle:

| Event | Amount |
|---|---:|
| Initial treasury | 100 tokens |
| Agent spending cap | 80 tokens |
| Task budget | 20 tokens |
| Collateral deposited | 10 tokens |
| Signed vendor usage | 6 tokens |
| Vendor distribution | 6 tokens |
| Unused collateral refund | 4 tokens |
| Final treasury | 94 tokens |

This is a local synthetic demonstration using an isolated Token-2022 mint. It is not a real commercial transaction or a mainnet deployment.

## 09 — Technology stack

| Technology | Role |
|---|---|
| Solana | On-chain financial infrastructure |
| Anchor | Solana program framework |
| Rust | Controller implementation |
| TypeScript | Agent and application logic |
| Node.js | Service runtime |
| Gemini | Agent reasoning and embeddings |
| Firecrawl | Supplier discovery and extraction |
| Supabase | Evidence storage and database |
| PostgreSQL | Structured data and persistence |
| pgvector | Semantic retrieval |
| Expo / React Native | Mobile application |
| Surfpool | Local Solana development environment |

Each technology has a defined responsibility. The architecture is not intended to make every component a blockchain transaction.

## 10 — Repository map

```text
quoranta-core/
│
├── apps/
│   └── mobile/                 # Mobile application
│
├── programs/
│   └── quoranta-controller/    # Solana financial authority program
│
├── services/
│   └── agent-runtime/          # Agent orchestration and execution
│
├── tools/
│   └── procurement-api/        # Procurement and evidence services
│
├── packages/
│   └── quoranta-sdk/           # SDK source
│
├── supabase/
│   └── migrations/             # Database schema and migrations
│
├── docs/
│   ├── adr/                    # Architecture decision records
│   ├── handover/               # Engineering handover
│   └── research/               # Technical research
│
├── scripts/                    # Demonstration and development scripts
├── tests/                      # Test assets
│
├── Anchor.toml
├── Cargo.toml
├── pnpm-workspace.yaml
└── package.json
```

## 11 — Developer quickstart

### Requirements

- Node.js 24+
- pnpm 12+
- Rust toolchain
- Solana CLI
- Anchor
- Access to the required service credentials for the component being used

### Clone

```bash
git clone https://github.com/Vicgrace01/quoranta-core.git
cd quoranta-core
```

### Install

```bash
pnpm install
```

### Configure

Use `.env.example` as a reference for the required environment variables. Configure secrets through local environment files or your deployment secret manager.

Never commit:

- Private keys or wallet JSON files.
- Gemini API keys.
- Supabase service-role credentials.
- Procurement API bearer tokens.
- Production environment files.

### Targeted verification

```bash
pnpm procurement:test
pnpm agent:test
pnpm quoranta:agent-sdk:test
node --test tools/procurement-api/semantic-memory.test.mjs
cargo test -p quoranta-controller --lib
```

These commands target specific test suites. They do not imply that the full system can currently be built and deployed with one command.

## 12 — Security and trust

Financial authority must not depend on the good intentions of an AI model.

Quoranta's design principles include:

**Explicit ownership**

Treasury ownership remains separate from agent execution.

**Bounded authorization**

Agents operate within configured spending policies.

**Vendor controls**

An AI-generated recommendation does not automatically approve a supplier.

**Evidence integrity**

Procurement artifacts are preserved and checked independently of the model's reasoning.

**On-chain authority**

Financial policy and treasury state are designed to be enforced by the Solana controller.

**Credential isolation**

Sensitive service credentials belong in server-side environments, never in public client bundles.

Quoranta is experimental software. It has not completed an independent security audit and must not be treated as production-ready financial custody infrastructure.

## 13 — Product roadmap

The roadmap is organised around increasing the trustworthiness and usability of autonomous financial execution.

| Track | Objective |
|---|---|
| Protocol assurance | Complete and validate controller and Payment Channels integration |
| Agent reliability | Strengthen policy checks and execution safeguards |
| Procurement intelligence | Improve evidence quality, provenance and retrieval |
| Developer infrastructure | Deliver stable SDKs, APIs and reproducible setup |
| Application experience | Develop owner, agent and vendor workflows |
| Operational readiness | Build deployment, monitoring, incident response and security controls |

The priority is not simply to add more agent capabilities. It is to make every financial action increasingly constrained, explainable, and verifiable.

## 14 — Documentation

- [Technical Report](docs/reports/Quoranta_Technical_Report_and_Product_Documentation.docx)
- [Product Boundary — ADR 0001](docs/adr/0001-product-boundary.md)
- [Source of Financial Truth — ADR 0002](docs/adr/0002-source-of-financial-truth.md)
- [Engineering Handover](docs/handover/README.md)
- [Mobile Application Guide](apps/mobile/README.md)

Additional protocol, API, deployment, and security documentation will be maintained as those interfaces mature.

## 15 — Contributing

Quoranta is an evolving infrastructure project.

Contributions should prioritise:

- Financial correctness.
- Security and authorization boundaries.
- Reproducible tests.
- Clear architectural responsibilities.
- Source-backed procurement evidence.
- Reliable developer experience.

For significant architectural changes, open an issue or discussion before implementation.

## 16 — Project disclaimer

Quoranta is under active development. Some components are implemented foundations, some have been demonstrated in local environments, and others remain architectural objectives.

No claim of independent audit, production deployment, commercial adoption, or mainnet settlement is made by this repository.

The project is not currently a recommendation to deploy real funds.

---

<div align="center">

### QUORANTA

**Autonomous intelligence. Explicit financial authority.**

Financial infrastructure for the agentic economy.

Built on Solana.

</div>
