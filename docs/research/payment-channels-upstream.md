# Payment Channels Upstream Reference

Repository: https://github.com/solana-foundation/payment-channels
Commit: 3ffa4d6728ad88e4a9667a76ad9ccd68a302c696
Commit timestamp: 2026-08-07T09:40:51-04:00
Local source: /home/vicgrace/src/payment-channels

Deployment documentation identifies:
CHNLxYvVA28MJP9PrFuDXccuoGXAx7jBacfLEkahyGsX

Required integration verification:
- Exact program ID and cluster.
- Exact open instruction discriminator and 14-account ABI.
- Channel and escrow ATA derivations.
- Treasury PDA signer through invoke_signed.
- Separate rent payer signer.
- Settlement and distribution behavior.
- Unused deposit refund and channel rent recovery.
- Replay protection.
- Concurrent treasury reservation enforcement.

No CPI compatibility is considered proven until tested.
