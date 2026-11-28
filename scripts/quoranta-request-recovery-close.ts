import {
  Connection,
  Keypair,
  PublicKey,
} from "@solana/web3.js";

import {
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";

import {
  QuorantaClient,
  QUORANTA_PROGRAM_ID,
  PAYMENT_CHANNELS_PROGRAM_ID,
  loadKeypair,
} from "../packages/quoranta-sdk/src/index";

async function main() {
  const rpc = "http://127.0.0.1:8899";
  const channel = new PublicKey(
    "EWjyWYPdgXGtoGkxmz6Q7FdboiYMYyqCwA23CfdJyXC9"
  );
  const treasury = new PublicKey(
    "369M5hwazg7FGjHvAiReyqmLGHVfCfTsDAjRyswUNPSu"
  );

  const ownerPath =
    `${process.env.HOME}/.config/solana/quoranta-surfpool.json`;

  const owner = loadKeypair(ownerPath);
  const connection = new Connection(rpc, "confirmed");

  const fail = (message: string): never => {
    throw new Error(`RECOVERY SAFETY STOP: ${message}`);
  };

  if (rpc !== "http://127.0.0.1:8899") {
    fail("Unexpected RPC endpoint.");
  }

  if (!owner.publicKey.equals(
    new PublicKey("3wCdyyR951SmUraFKXdnmKxQCf55zsJ3r6uRQNhs6bJs")
  )) {
    fail("Owner wallet does not match the original treasury owner.");
  }

  const [controllerInfo, paymentInfo, treasuryInfo, channelInfo] =
    await connection.getMultipleAccountsInfo(
      [
        QUORANTA_PROGRAM_ID,
        PAYMENT_CHANNELS_PROGRAM_ID,
        treasury,
        channel,
      ],
      "confirmed"
    );

  if (!controllerInfo?.executable) fail("Updated controller is unavailable.");
  if (!paymentInfo?.executable) fail("Payment Channels program is unavailable.");
  if (!treasuryInfo || treasuryInfo.data.length !== 138) {
    fail("Original treasury account is missing or malformed.");
  }
  if (!channelInfo ||
      !channelInfo.owner.equals(PAYMENT_CHANNELS_PROGRAM_ID) ||
      channelInfo.data.length !== 256) {
    fail("Original Payment Channels account is missing or malformed.");
  }

  const td = treasuryInfo.data;
  const cd = channelInfo.data;

  const storedOwner = new PublicKey(td.subarray(8, 40));
  const treasuryId = td.subarray(40, 72);
  const mint = new PublicKey(td.subarray(72, 104));
  const tokenProgram = new PublicKey(td.subarray(104, 136));

  if (!storedOwner.equals(owner.publicKey)) {
    fail("Treasury owner identity mismatch.");
  }

  const [derivedTreasury, treasuryBump] =
    PublicKey.findProgramAddressSync(
      [
        Buffer.from("treasury"),
        storedOwner.toBuffer(),
        treasuryId,
      ],
      QUORANTA_PROGRAM_ID
    );

  if (!derivedTreasury.equals(treasury) || treasuryBump !== td[137]) {
    fail("Treasury PDA derivation mismatch.");
  }

  if (!new PublicKey(cd.subarray(88, 120)).equals(treasury)) {
    fail("Channel payer is not this treasury.");
  }

  if (!new PublicKey(cd.subarray(184, 216)).equals(mint)) {
    fail("Channel mint does not match treasury mint.");
  }

  if (cd[0] !== 1 || cd[1] !== 1) {
    fail("Unsupported Payment Channels account version.");
  }

  if (cd[3] !== 0) {
    fail("Channel is not OPEN; refusing to submit another close request.");
  }

  const deposit = cd.readBigUInt64LE(12);
  const settled = cd.readBigUInt64LE(20);
  const closureStartedAt = cd.readBigInt64LE(36);
  const gracePeriod = cd.readUInt32LE(52);

  if (deposit !== 10_000_000n || settled !== 0n ||
      closureStartedAt !== 0n || gracePeriod !== 3_600) {
    fail("Channel does not match the expected 10-token, unsettled recovery case.");
  }

  const salt = cd.readBigUInt64LE(4);
  const openSlot = cd.readBigUInt64LE(248);
  const payee = new PublicKey(cd.subarray(120, 152));
  const agent = new PublicKey(cd.subarray(152, 184));

  const [derivedChannel, channelBump] = PublicKey.findProgramAddressSync(
    [
      Buffer.from("channel"),
      treasury.toBuffer(),
      payee.toBuffer(),
      mint.toBuffer(),
      agent.toBuffer(),
      Buffer.from(new Uint8Array(
        new BigUint64Array([salt]).buffer
      )),
      Buffer.from(new Uint8Array(
        new BigUint64Array([openSlot]).buffer
      )),
    ],
    PAYMENT_CHANNELS_PROGRAM_ID
  );

  if (!derivedChannel.equals(channel) || channelBump !== cd[2]) {
    fail("Original channel PDA derivation mismatch.");
  }

  const escrowAta = getAssociatedTokenAddressSync(
    mint, channel, true, tokenProgram
  );

  const treasuryAta = getAssociatedTokenAddressSync(
    mint, treasury, true, tokenProgram
  );

  const [escrowInfo, treasuryTokenInfo] = await Promise.all([
    connection.getAccountInfo(escrowAta, "confirmed"),
    connection.getAccountInfo(treasuryAta, "confirmed"),
  ]);

  function tokenBalance(info: typeof escrowInfo, label: string): bigint {
    if (!info || !info.owner.equals(tokenProgram) || info.data.length < 72) {
      fail(`${label} is missing or malformed.`);
    }
    return info.data.readBigUInt64LE(64);
  }

  const escrowBefore = tokenBalance(escrowInfo, "Escrow ATA");
  const treasuryBefore = tokenBalance(treasuryTokenInfo, "Treasury ATA");

  if (escrowBefore !== deposit || treasuryBefore !== 90_000_000n) {
    fail("Recovery token balances do not match the verified baseline.");
  }

  console.log("========== RECOVERY PRECHECK PASSED ==========");
  console.log("Owner:", owner.publicKey.toBase58());
  console.log("Treasury:", treasury.toBase58());
  console.log("Channel:", channel.toBase58());
  console.log("Vendor:", payee.toBase58());
  console.log("Deposit:", deposit.toString());
  console.log("Already settled:", settled.toString());
  console.log("Grace period:", gracePeriod, "seconds");
  console.log("Escrow:", escrowBefore.toString());
  console.log("Treasury:", treasuryBefore.toString());

  const client = new QuorantaClient({
    connection,
    owner,
    mint,
    treasuryId,
    tokenProgramId: tokenProgram,
  });

  console.log("\nSubmitting ONE owner-authorised close request...");

  const signature = await client.requestChannelClose(channel);

  console.log("Close-request transaction:", signature);

  const updated = await connection.getAccountInfo(channel, "confirmed");

  if (!updated || updated.data.length !== 256) {
    fail("Channel disappeared after close request.");
  }

  const updatedData = updated.data;
  const status = updatedData[3];
  const startedAt = updatedData.readBigInt64LE(36);

  if (status !== 2 || startedAt <= 0n) {
    fail(`Expected CLOSING state with start timestamp; status=${status}.`);
  }

  const [escrowAfterInfo, treasuryAfterInfo] = await Promise.all([
    connection.getAccountInfo(escrowAta, "confirmed"),
    connection.getAccountInfo(treasuryAta, "confirmed"),
  ]);

  const escrowAfter = tokenBalance(escrowAfterInfo, "Escrow after close");
  const treasuryAfter = tokenBalance(treasuryAfterInfo, "Treasury after close");

  if (escrowAfter !== escrowBefore || treasuryAfter !== treasuryBefore) {
    fail("Token balances unexpectedly changed during requestClose.");
  }

  console.log("\n========== CLOSE REQUEST VERIFIED ==========");
  console.log("Status: CLOSING");
  console.log("Closure started (Unix seconds):", startedAt.toString());
  console.log("Grace period ends (Unix seconds):",
    (startedAt + BigInt(gracePeriod)).toString());
  console.log("Escrow remains:", escrowAfter.toString());
  console.log("Treasury remains:", treasuryAfter.toString());
  console.log("Settlement amount: 0");
  console.log("Vendor payout: 0");
  console.log("No second payment channel opened.");
  console.log("=============================================");
}

main().catch(error => {
  console.error("\nRECOVERY CLOSE REQUEST FAILED:", error.message);
  process.exitCode = 1;
});
