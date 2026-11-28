# Quoranta — Project Handover Pack

**Purpose:** Give a new engineer or AI coding agent enough context to continue Quoranta without reconstructing the product decisions from chat history.

## Read in this order

1. [`docs/PROJECT_HANDOVER.md`](docs/PROJECT_HANDOVER.md) — product definition, decisions, current status, scope, and rules for future agents.
2. [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — component architecture, on-chain account model, Payment Channels integration, request and settlement flows.
3. [`docs/TECHNICAL_SPIKE.md`](docs/TECHNICAL_SPIKE.md) — first implementation gate: prove that Quoranta's treasury PDA can fund the official Payment Channels `open` instruction through CPI.
4. [`docs/BUILD_PLAN.md`](docs/BUILD_PLAN.md) — implementation sequence, repo layout, acceptance criteria, demo and handoff protocol.

## Current project status

- Product direction: **locked provisionally** as Quoranta Core — a policy-enforced shared-collateral controller for autonomous agent purchases through Solana Payment Channels.
- Existing implementation: **not established by this handover**. This package is a blueprint; it does not claim a repository, smart contract, SDK, dashboard, or CPI test already exists.
- First engineering task: **CPI feasibility spike**. Do not build the dashboard before this passes.
- Network for development: local validator first; devnet for the judged demo if the required Payment Channels program is available there. Do not use real mainnet funds for development.

## Important

The official Payment Channels repository is actively maintained. Pin a specific upstream commit and verify its current program ID, instruction ABI, generated clients, and deployment status before coding against it. The instruction reference currently labels itself a draft, while the repository README says the program is live on mainnet. Treat the deployed program and source at the pinned commit as authoritative, not copied snippets in this document.
