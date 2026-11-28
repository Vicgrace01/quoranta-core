# ADR 0001 — Product boundary

Status: Accepted provisionally

Quoranta is the financial authority layer for autonomous agents. Its first supported execution rail is Solana Payment Channels.

The initial product owns:
- agent identities and spending mandates;
- shared treasury policy;
- channel authorization;
- metered payment lifecycle orchestration;
- settlement/reconciliation evidence.

Payment Channels supplies the underlying escrow and voucher primitive. Quoranta must add a meaningful policy-enforced purchasing workflow rather than merely re-skinning that primitive.