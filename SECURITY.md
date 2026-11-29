# Security policy

Quoranta handles workflows that can ultimately move treasury assets. Security-sensitive changes require particular care.

## Scope

Reports may concern treasury ownership or spending policy, vendor approval, account validation and Payment Channels CPI behavior, voucher validation and replay protection, agent tool sequencing, authenticated endpoints, procurement evidence integrity, SSRF controls, or secret exposure.

## Reporting a vulnerability

Please do not publish an unpatched vulnerability, exploit instructions or private wallet/service credentials in a public issue. Use GitHub's private vulnerability reporting feature for this repository when available. If it is not enabled, contact the maintainers through a private channel and include a concise impact description and reproduction steps.

Do not send seed phrases, private keys or production tokens as part of a report.

## Security assumptions

- Model output, user task text and provider web pages are untrusted.
- Supplier identity and payment destination are separate facts; a provider website does not prove wallet ownership.
- Vendor approval and spending limits must be checked independently of the model.
- Private Supabase evidence supports research and traceability; it is not financial authority.
- Confirmed Solana state is authoritative for treasury custody and settlement.
- Client-side checks are not a replacement for server-side and on-chain checks.

## Current assurance level

This repository is a working prototype. It has not undergone an independent security audit or formal verification, and it is not represented as production-ready. See [implementation status](docs/STATUS.md) for known integration gates.
