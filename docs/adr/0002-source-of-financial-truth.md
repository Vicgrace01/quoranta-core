# ADR 0002 — Financial source of truth

Status: Accepted provisionally

Confirmed Solana account and transaction state is authoritative for treasury funds, active channel collateral, settlement and refunds.

Supabase/PostgreSQL may store identity, configuration, notifications, and indexed projections. Those records are not authoritative for whether USDC exists, is escrowed, or has settled.

All token arithmetic uses integer base units.