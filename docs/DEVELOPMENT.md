# Development setup

## Toolchain

The root package declares Node.js 24 or newer. The repository uses pnpm 12.3.4. Rust controller work requires Rust 1.89 or newer. On-chain integration additionally requires compatible Solana CLI, Anchor and Payment Channels build artifacts.

## Install

```bash
pnpm install --frozen-lockfile
```

## Mobile application

```bash
pnpm dev
```

Useful alternatives:

```bash
pnpm mobile:expo-go
pnpm mobile:android
pnpm mobile:ios
pnpm mobile:typecheck
pnpm mobile:export
```

The checked-in mobile environment example targets a local Surfpool RPC. For Devnet, deliberately change the public RPC and chain settings together. Never put a private key, Supabase service-role key or server API token in an `EXPO_PUBLIC_*` variable; those values are bundled into the client.

## Agent and procurement services

The root scripts read local environment files from the user's home directory:

- `$HOME/.quoranta-agent.env`
- `$HOME/.quoranta-gemini.env`
- `$HOME/.quoranta-procurement.env`
- `$HOME/.quoranta-firecrawl.env`
- `$HOME/.quoranta-supabase.env`

Create these files locally with the variables required by the relevant service. Keep them outside the repository and restrict their filesystem permissions. Do not paste secrets into issues, pull requests or logs.

Start the services:

```bash
pnpm procurement:dev
pnpm agent:dev
```

The agent service calls the procurement API using its bearer token. Configure both sides consistently before running an authenticated local flow.

## Local Solana workflow

Use an isolated local validator or Surfpool and synthetic tokens for development. Keep owner, agent, vendor and fee-payer identities separate in tests. Do not use a personal wallet holding real assets as a fixture.

## Reproducibility

Before opening a pull request, run the commands in [Testing](TESTING.md). Record any required external artifact versions and do not silently substitute a different Payment Channels program build.
