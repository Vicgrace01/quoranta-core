# Quoranta Core — Technical Spike: Treasury PDA → Payment Channels `open` CPI

**Priority:** P0 / first engineering task
**Goal:** prove that Quoranta's treasury PDA can fund an official Payment Channels channel through CPI.
**Do not build:** dashboard, full SDK, MCP or marketplace before this passes.

## 1. What must be proven

A Quoranta program owns a Treasury PDA and its canonical token account for the selected test stablecoin mint. The program receives an authorised outer request signed by a registered agent and invokes the official Payment Channels `open` instruction. The Treasury PDA signs as the Payment Channels `payer` using `invoke_signed`. A separate normal `rent_payer` signs the outer transaction to fund channel PDA / escrow ATA rent.

Success means all of these are true:

1. CPI returns success.
2. Payment Channels channel PDA exists and deserializes as expected.
3. Channel fields bind the intended treasury payer, vendor payee, mint and agent `authorized_signer`.
4. Treasury ATA decreases by exactly the deposit.
5. Channel escrow ATA receives the deposit.
6. No treasury private key exists; signing is via the Quoranta PDA seeds.

## 2. Verify upstream before coding

```bash
git clone https://github.com/solana-foundation/payment-channels.git
cd payment-channels
git rev-parse HEAD
```

Record the output in Quoranta's `tests/fixtures/payment-channels-commit.txt`.

Inspect these files at that commit:

- `README.md`
- `docs/003-program-instructions.md`
- `docs/001-payment-channel-state-machine.md`
- `program/payment_channels/src/...` (find the actual `open` handler and constants)
- generated Rust and TypeScript clients
- build scripts / deployment configuration

The README says the program is live on mainnet at:

`CHNLxYvVA28MJP9PrFuDXccuoGXAx7jBacfLEkahyGsX`

Do not assume that the same program is deployed on devnet. Verify with RPC or deploy the pinned upstream source to the local validator / permitted devnet environment.

The upstream README lists build/test setup commands including `just setup`, `just build-program`, `just generate-client`, and `just test-program`. Follow the pinned repository's current commands rather than assuming they remain unchanged.

## 3. Outer request authentication

Recommended MVP arrangement:

- Registered agent public key is passed as an outer Quoranta instruction signer.
- The program derives the AgentPolicy PDA from `(treasury, agent_pubkey)` and checks active status and deposit cap.
- That same agent public key is passed to Payment Channels as `authorized_signer` (voucher signer).
- A separate `rent_payer` keypair signs the outer transaction and funds SOL rent / transaction fees.
- Quoranta treasury PDA is passed as Payment Channels `payer` and signs the CPI using `invoke_signed`.

The agent is not required to sign the upstream `open` instruction as `authorized_signer`; the current instruction reference says the `authorized_signer` key is a public key bound into channel state. The `payer` is the signer on upstream `open`.

## 4. Exact upstream `open` ABI to verify

Current instruction reference says `open` uses discriminator `1`, then little-endian fields:

`salt:u64 || deposit:u64 || grace_period:u32 || open_slot:u64 || count:u32 || entries[count × (recipient:32 bytes || bps:u16)]`

Current documented account order (exactly 14):

0. payer — Treasury PDA, signer+writable
1. rent_payer — separate signer+writable
2. payee — demo vendor public key
3. mint — configured test mint
4. authorized_signer — agent Ed25519 public key
5. channel — Payment Channels PDA, writable
6. payer_token_account — treasury PDA canonical ATA, writable
7. channel_token_account — channel canonical escrow ATA, writable
8. token_program
9. system_program
10. rent sysvar
11. associated_token_program
12. event_authority PDA
13. self_program / Payment Channels program account

The current instruction reference states that `open` rejects both missing and extra accounts. `distribute` is the exception with a fixed account prefix plus a dynamic recipient-account tail. Build against the pinned generated client / source; do not retype assumptions into a new ABI without tests.

## 5. Correct role assignment

| Role | MVP key/account |
|---|---|
| `payer` | Quoranta Treasury PDA |
| `payer_token_account` | Treasury PDA ATA |
| `rent_payer` | Separate operator/relayer keypair (SOL only) |
| `payee` | Vendor keypair public key |
| `authorized_signer` | Agent Ed25519 public key |

The agent signs cumulative vouchers; the vendor is the payee. Do not reverse those roles.

## 6. Minimal test plan

### Test A — account derivation and token account

- Create local test mint with known decimals (e.g. 6) or verified test USDC mint on chosen network.
- Create Treasury PDA and its canonical ATA.
- Mint/transfer 100 units of test stablecoin to treasury.
- Derive Payment Channels channel PDA with upstream helper using payer, payee, mint, agent signer, salt and current open slot.
- Derive channel escrow ATA with upstream helper.

### Test B — one CPI open

- Request a 70-unit channel.
- Pass exact CPI accounts in exact order.
- Call Payment Channels `open` with treasury PDA signer seeds.
- Assert channel PDA exists and channel state has expected values.
- Assert treasury goes 100 → 30 and channel escrow receives 70.

### Test C — account and signer negative tests

- Wrong treasury ATA authority → fail.
- Wrong Payment Channels program ID → fail in Quoranta before CPI.
- Wrong token program → fail.
- Unregistered agent → fail.
- Revoked agent → fail.
- Non-allowlisted vendor → fail.
- Deposit above per-agent cap → fail.
- Extra/missing upstream CPI account → fail (confirm precise upstream error).

### Test D — concurrency

- Use two different agents and two unique request IDs.
- Fire 70 + 70 channel requests concurrently against 100.
- Exactly one succeeds; final treasury balance = 30; exactly one 70-unit channel exists.
- Retry the failed request with same ID; no second channel.

## 7. Important derivation rules

Current upstream docs say:

- Channel seeds: `[b"channel", payer, payee, mint, authorized_signer, salt_u64_le, open_slot_u64_le]`.
- `open_slot` must be no later than current slot and no more than 1,500 slots old.
- `salt` disambiguates same participant tuples.
- Upstream recommends choosing salt off-chain so channel PDA and escrow ATA are close to bump 255 to reduce repeated on-chain PDA derivation compute.
- Zero-entry distribution preimage (`count = 0`) is legal according to current state machine docs and makes payee receive 100% of the pool. Verify at pinned commit.

Do not spend time on salt bump optimisation before one correct CPI works. Add salt grinding as the next optimisation.

## 8. Settlement follow-up (after Test B passes)

1. Agent signs the exact 50-byte cumulative voucher:
   - `[0x56, 0x01]`
   - channel PDA bytes (32)
   - cumulative amount `u64 LE`
   - expiry `i64 LE`
2. Vendor validates agent signature off-chain.
3. Vendor payee key signs a transaction with the Ed25519 precompile instruction immediately before `settleAndSeal` (when final voucher is included).
4. `settleAndSeal` moves channel to SEALED and applies final voucher.
5. Permissionless `distribute` receives canonical distribution preimage and exact account list.
6. Assert vendor receives 25 from a 70 deposit and treasury receives 45 back.

The Payment Channels docs state that a sealed channel's unused funds can be refunded immediately by `distribute` / `withdrawPayer`; channel PDA rent reclaim can be deferred until the open-slot window permits deallocation.

## 9. Failure diagnosis

Classify failure before changing architecture:

- `PrivilegeEscalation` / missing signer: verify `invoke_signed` seed slices, PDA bump, writable/signer privileges and outer instruction account flags.
- Invalid account / wrong account count: compare with exact upstream handler slice and current generated client. No extra accounts.
- Invalid payer token account: verify ATA owner equals treasury PDA, mint and token program.
- Unknown program / program not executable: verify cluster deployment and program ID.
- `open_slot` failure: fetch fresh slot and rebuild address/transaction; the window is 1,500 slots.
- Channel PDA mismatch: verify seed byte order and little-endian salt/open slot.
- CU exhaustion: first prove correctness, then add salt bump-255 grinding and profile compute.
- Rent failure: ensure separate rent payer has enough SOL; this should not require treasury PDA to hold SOL.

## 10. Gate decision

**PASS:** one real CPI open has debited the treasury PDA ATA into a valid Payment Channels escrow and all expected channel fields are correct.

**NOT PASS:** a mocked transfer, a normal keypair payer, direct call to Payment Channels without Quoranta CPI, or a UI-only balance change.

Do not start dashboard work until PASS.
