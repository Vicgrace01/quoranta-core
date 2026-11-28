# Quoranta Mobile

Wallet-connected mobile application for Quoranta treasury owners, agents, and vendors. Built with Expo SDK 58, React Native, Expo Router, TypeScript, and Solana Mobile Wallet UI.

## Setup

From the monorepo root, run `pnpm install`. Copy `.env.example` to `.env.local` and configure a reachable Solana RPC endpoint.

The supplied example targets local Surfpool from an Android emulator at `10.0.2.2:8899`, using the `solana:localnet` chain identifier. For public Devnet, use `https://api.devnet.solana.com` and `solana:devnet`.

Never put server API keys or bearer tokens in `EXPO_PUBLIC_` variables.

## Run

`pnpm --filter @quoranta/mobile start`

`pnpm --filter @quoranta/mobile android`

## Validate

`pnpm mobile:typecheck`

`pnpm --filter @quoranta/mobile lint`

Application routes are in `src/app/`. This is a working prototype, not a signed app-store release.
