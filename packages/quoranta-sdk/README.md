# Quoranta TypeScript SDK

The SDK interacts with the deployed Quoranta Anchor controller.

## Features

- Treasury PDA derivation and initialization
- Treasury Token-2022 associated account creation
- Agent registration and policy updates
- Vendor allowlisting and revocation
- Treasury pause and resume
- Payment Channel opening through the official Payment Channels CPI
- Request receipt and channel PDA derivation
- Treasury collateral balance inspection

The SDK reads the generated Anchor IDL from:

`target/idl/quoranta_controller.json`

Build the Anchor program before running the SDK.

## Two-agent demo

The demo creates a fresh Token-2022 mint and treasury, funds the treasury
with 100 test tokens, registers two independent agents, and allowlists a
vendor.

Agent A opens a 70-token channel. Agent B then tries to open another
70-token channel and must be rejected because only 30 test tokens remain.

The demo uses test tokens, not real USDC.
