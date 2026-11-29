# Quoranta demo video

## Target

A 90–120 second product demonstration for the Dev3pack submission.

## Storyboard

| Time | Screen | Narration |
| --- | --- | --- |
| 0:00–0:12 | Quoranta landing page | AI agents can research and act, but they should not receive unrestricted access to company funds. |
| 0:12–0:35 | Owner control center | Owners connect a Solana wallet, create a treasury, define agent spending limits, approve vendors and retain emergency pause control. |
| 0:35–0:58 | Agent Workspace | The agent discovers provider information, evaluates source evidence and inspects live treasury, agent and vendor authority before preparing a payment. |
| 0:58–1:20 | Agent voucher and Vendor Workspace | The agent signs a cumulative usage voucher. The vendor verifies the signed payload and the channel before requesting settlement. |
| 1:20–1:45 | Devnet program and repository | The Solana controller enforces financial policy. Procurement evidence is kept separately from the on-chain source of financial authority. |
| 1:45–2:00 | Closing screen | Quoranta: Give agents buying power. Keep the treasury yours. |

## Recording setup

- Open https://quoranta-web.onrender.com/ in a clean desktop browser.
- Use a 1440 × 900 or similar desktop viewport.
- Hide unrelated tabs, bookmarks and desktop notifications.
- Use a microphone; keep narration focused on the product story.
- Keep the final video between 90 and 120 seconds.
- Use captions for Intelligence, Evidence, Authority and Settlement.
- Show the Devnet controller only as a deployed program, not as proof of a completed real-world supplier purchase.

## Demo evidence and limitations

`pnpm quoranta:demo` is a local two-agent demonstration using synthetic Token-2022 test tokens. It shows a shared-collateral constraint, signed voucher, vendor settlement and refund on a local Solana environment. It is not a real supplier purchase or a public Devnet transaction.

`pnpm agent:local-e2e` uses synthetic procurement fixtures and local Solana execution. Do not present its synthetic provider or prices as a real commercial offer.

The hosted agent runtime is configured in readiness-only mode. Do not imply that the public hosted service currently performs autonomous financial execution.

Only show a transaction as a live Devnet transaction when its signature can be opened and verified on Solana Explorer.
