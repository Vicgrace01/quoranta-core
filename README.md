 <div align="center">

# QUORANTA

### FINANCIAL AUTHORITY FOR AUTONOMOUS AGENTS

**Research. Decide. Authorize. Settle.**

Quoranta is an agentic procurement and financial-control infrastructure built around Solana. It connects AI-driven supplier discovery with verifiable evidence, owner-defined treasury policies, and bounded, usage-based settlement.

[Architecture](#architecture) · [How It Works](#how-it-works) · [Technology](#technology) · [Developer Setup](#developer-setup) · [Security](#security)

</div>

---

## The Problem

AI agents are becoming capable of researching suppliers, comparing services, negotiating tasks, and initiating workflows.

But giving an agent the ability to act financially introduces a different problem:

**How do you let an autonomous agent spend money without giving it unrestricted control over the treasury?**

Traditional payment infrastructure is built around human approval, fixed transactions, or broad wallet permissions. Autonomous procurement needs a more controlled model.

Quoranta is being built to provide that missing financial authority layer.

## What Quoranta Does

Quoranta separates the intelligence that recommends an action from the authority that permits it.

| Layer | Responsibility |
|---|---|
| Procurement intelligence | Discovers suppliers and evaluates source-backed information |
| Evidence infrastructure | Stores procurement artifacts and retrieves relevant historical evidence |
| Agent runtime | Coordinates research, evaluation, policy inspection and payment preparation |
| Financial authority | Enforces treasury ownership, agent permissions and vendor approval |
| Settlement | Supports collateralized, usage-based payment workflows |

The agent can recommend and prepare an action. Financial authority remains governed by explicit policies and on-chain state.

## Architecture

```mermaid
flowchart TB
    A["Autonomous Procurement Agent"]
    B["Supplier Discovery"]
    C["Evidence & Semantic Memory"]
    D["Authority Inspection"]
    E["Solana Treasury Controller"]
    F["Payment Channels"]
    G["Vendor Voucher"]
    H["Settlement & Refund"]

    A --> B
    B --> C
    C --> A
    A --> D
    D --> E
    E --> F
    F --> G
    G --> H

    style A fill:#111827,color:#ffffff,stroke:#64748b
    style E fill:#111827,color:#ffffff,stroke:#14b8a6
    style H fill:#0f766e,color:#ffffff,stroke:#14b8a6
```

*Conceptual system flow. The full production settlement path remains under development and is not represented as a completed mainnet deployment.*

## How It Works

### 01 — Discover

The procurement layer searches for potential suppliers and retrieves publicly available information using Firecrawl.

### 02 — Establish evidence

Supplier information is converted into structured procurement evidence. Source artifacts are stored in private Supabase Storage, with content hashes and semantic retrieval supporting evidence reuse.

### 03 — Evaluate

The agent evaluates potential providers against task requirements and available evidence.

### 04 — Inspect authority

Before payment preparation, the runtime checks the relevant treasury, approved vendor status, and agent spending policy.

### 05 — Prepare funding

A bounded payment is prepared against the configured financial authority and task budget.

### 06 — Settle usage

The intended Payment Channels workflow uses collateral and vendor-signed cumulative usage vouchers to determine the amount payable and any unused amount refundable.

The system is designed to make financial authorization explicit rather than treating an AI-generated recommendation as permission to spend.

## On-chain Financial Model

Quoranta's Solana controller is designed to enforce the relationship between treasury owners, authorized agents, approved vendors, and payment channels.

Current controller capabilities include:

- Treasury initialization.
- Agent registration and spending-policy configuration.
- Vendor approval and status management.
- Treasury pause controls.
- Agent channel opening through a Payment Channels CPI integration.
- Owner-requested channel closure for recovery.

**Program ID**

```text
FDzTkSUmjAkAnwxXJZ6kTfkE2mrDHdHZjPao9Q7aargK
```

The program and settlement workflow are under active development. The presence of an instruction or integration in the codebase should not be interpreted as proof of a completed security audit or production deployment.

## Verified Local Demonstration

The project has exercised a synthetic payment lifecycle in a local Surfpool environment using an isolated Token-2022 mint.

| Demonstration event | Amount |
|---|---:|
| Initial treasury balance | 100 tokens |
| Agent spending cap | 80 tokens |
| Task budget | 20 tokens |
| Collateral deposited | 10 tokens |
| Vendor-signed usage voucher | 6 tokens |
| Vendor settlement | 6 tokens |
| Unused collateral refunded | 4 tokens |
| Final treasury balance | 94 tokens |

This demonstrates the tested local accounting flow. It is **not** a real-world purchase, mainnet transaction, or independent security assessment.

## Technology

| Domain | Technologies |
|---|---|
| Blockchain | Solana, Anchor, Rust |
| Settlement | Payment Channels integration |
| Agent intelligence | Gemini API, TypeScript, Node.js |
| Procurement research | Firecrawl |
| Evidence and memory | Supabase, PostgreSQL, pgvector |
| Mobile application | Expo, React Native |
| Local blockchain development | Surfpool |
| Testing | Node.js test runner, TypeScript tests, Rust tests |

## Repository Structure

```text
quoranta-core/
├── apps/
│   └── mobile/                 # Expo mobile application
├── docs/
│   ├── adr/                    # Architecture decision records
│   ├── handover/               # Engineering handover material
│   └── research/               # Upstream technical research
├── packages/
│   └── quoranta-sdk/           # SDK source
├── programs/
│   └── quoranta-controller/    # Solana Anchor program
├── services/
│   └── agent-runtime/          # Autonomous agent runtime
├── tools/
│   └── procurement-api/        # Procurement and evidence API
├── supabase/
│   └── migrations/             # Database migrations
├── scripts/                   # Development and demonstration scripts
└── tests/                     # Additional test assets
```

## Developer Setup

### Prerequisites

- Node.js 24 or later
- pnpm 12
- Rust toolchain
- Solana CLI and Anchor
- A reachable Solana RPC endpoint
- Supabase and Gemini credentials for the relevant integrations

### Clone the repository

```bash
git clone https://github.com/Vicgrace01/quoranta-core.git
cd quoranta-core
```

### Install dependencies

```bash
pnpm install
```

### Configure your environment

Start from the supplied environment template:

```bash
cp .env.example .env
```

Configure the credentials and service endpoints required by the component you intend to run. Never commit actual API keys, wallet secrets, service-role keys, or private environment files.

For local mobile development, see [`apps/mobile/README.md`](apps/mobile/README.md).

## Engineering Verification

The recorded test results include:

| Test suite | Recorded result |
|---|---:|
| Procurement API | 24 passed |
| Semantic memory | 6 passed |
| Agent runtime | 28 passed |
| Agent SDK | 7 passed |
| Rust controller library tests | 2 passed |

**Recorded total: 65 Node.js tests and 2 Rust library tests.**

These are recorded suite results, not a claim that every test was rerun against every future commit. Full Payment Channels CPI integration testing still requires the upstream `PAYMENT_CHANNELS_SO` artifact.

## Security Model

Quoranta is being designed around explicit financial authority boundaries:

- Treasury ownership is separate from agent execution.
- Agents operate within configured spending policies.
- Vendor approval is not delegated to an unrestricted AI decision.
- Procurement evidence is stored separately from on-chain financial authority.
- Sensitive service credentials must remain server-side.
- Payment amounts are handled in integer base units.

Quoranta is an experimental financial infrastructure project. It has not been independently audited and should not be used to custody production funds.

For vulnerability reporting, see [`SECURITY.md`](SECURITY.md).

## Project Status

**Development stage: Working prototype**

Implemented components include the procurement evidence pipeline, agent runtime, Solana controller foundation, mobile application foundation, and local synthetic settlement demonstration.

Remaining work includes completing and validating the full Payment Channels integration, reproducible end-to-end deployment, broader protocol assurance, production operational controls, and security review.

We distinguish implemented functionality from planned capabilities. A working local demonstration is not equivalent to production readiness.

## Documentation

- [Technical Report](docs/reports/Quoranta_Technical_Report_and_Product_Documentation.docx)
- [Architecture Decision 0001 — Product Boundary](docs/adr/0001-product-boundary.md)
- [Architecture Decision 0002 — Source of Financial Truth](docs/adr/0002-source-of-financial-truth.md)
- [Engineering Handover](docs/handover/README.md)
- [Mobile Application Guide](apps/mobile/README.md)

## Contributing

We welcome technical discussion, issue reports, and contributions that improve the security, reliability, and usability of autonomous financial infrastructure.

Please open an issue before proposing major architectural changes.

## License

License terms are to be established for the complete repository. Until a root-level license is added, do not assume the repository is available for unrestricted reuse.

---

<div align="center">

**QUORANTA**

*Autonomous intelligence. Explicit financial authority.*

Built on Solana.

</div>
