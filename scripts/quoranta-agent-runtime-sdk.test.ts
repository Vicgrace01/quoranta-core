import test from "node:test";
import assert from "node:assert/strict";
import { createPublicKey, verify } from "node:crypto";
import { readFileSync } from "node:fs";

import {
  Connection,
  Keypair,
} from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";

import {
  createSignedChannelVoucher,
  deriveTreasury,
  QuorantaAgentClient,
  QuorantaVendorClient,
  verifySignedChannelVoucher,
  type OpenChannelResult,
} from "../packages/quoranta-sdk/src/index";

function makeOpenedChannel(deposit: bigint): OpenChannelResult {
  return {
    signature: "not-submitted",
    channel: Keypair.generate().publicKey,
    channelTokenAccount: Keypair.generate().publicKey,
    requestReceipt: Keypair.generate().publicKey,
    requestId: new Uint8Array(32).fill(1),
    salt: 2n,
    openSlot: 3n,
    deposit,
  };
}

const idl = JSON.parse(
  readFileSync("apps/mobile/src/idl/quoranta_controller.json", "utf8")
);

test("agent client uses public treasury identity and separate fee payer", () => {
  const treasuryOwner = Keypair.generate().publicKey;
  const feePayer = Keypair.generate();
  const treasuryId = new Uint8Array(32).fill(7);

  const client = new QuorantaAgentClient({
    connection: new Connection("http://127.0.0.1:8899", "confirmed"),
    treasuryOwner,
    feePayer,
    mint: Keypair.generate().publicKey,
    treasuryId,
    tokenProgramId: TOKEN_2022_PROGRAM_ID,
    idl,
  });

  assert.equal(client.treasuryOwner.toBase58(), treasuryOwner.toBase58());
  assert.equal(client.feePayer.publicKey.toBase58(), feePayer.publicKey.toBase58());
  assert.equal(client.treasury.toBase58(), deriveTreasury(treasuryOwner, treasuryId).toBase58());
  assert.equal("owner" in client, false);
  assert.equal("registerAgent" in client, false);
  assert.equal("setAgentPolicy" in client, false);
  assert.equal("allowVendor" in client, false);
});

test("agent signs canonical Payment Channels voucher", () => {
  const agent = Keypair.generate();
  const openedChannel = makeOpenedChannel(50_000_000n);
  const amount = 12_500_000n;
  const expiresAt = BigInt(Math.floor(Date.now() / 1000) + 600);

  const voucher = createSignedChannelVoucher({
    openedChannel,
    agent,
    cumulativeAmount: amount,
    expiresAt,
  });

  const message = Buffer.from(voucher.message);
  const publicKey = createPublicKey({
    key: Buffer.concat([
      Buffer.from("302a300506032b6570032100", "hex"),
      agent.publicKey.toBuffer(),
    ]),
    format: "der",
    type: "spki",
  });

  assert.equal(message.length, 50);
  assert.equal(message[0], 0x56);
  assert.equal(message[1], 0x01);
  assert.ok(message.subarray(2, 34).equals(openedChannel.channel.toBuffer()));
  assert.equal(message.readBigUInt64LE(34), amount);
  assert.equal(message.readBigInt64LE(42), expiresAt);
  assert.equal(
    verify(null, message, publicKey, Buffer.from(voucher.signature)),
    true
  );
});

test("agent cannot sign a zero or over-deposit voucher", () => {
  const agent = Keypair.generate();
  const openedChannel = makeOpenedChannel(10_000_000n);

  assert.throws(
    () => createSignedChannelVoucher({
      openedChannel,
      agent,
      cumulativeAmount: 0n,
    }),
    /must be positive/
  );

  assert.throws(
    () => createSignedChannelVoucher({
      openedChannel,
      agent,
      cumulativeAmount: 10_000_001n,
    }),
    /cannot exceed the channel deposit/
  );
});

test("agent cannot sign an expired voucher", () => {
  assert.throws(
    () => createSignedChannelVoucher({
      openedChannel: makeOpenedChannel(10_000_000n),
      agent: Keypair.generate(),
      cumulativeAmount: 1n,
      expiresAt: BigInt(Math.floor(Date.now() / 1000) - 1),
    }),
    /must be in the future/
  );
});


test("vendor settlement client uses vendor authority and independent fee payer", () => {
  const treasuryOwner = Keypair.generate().publicKey;
  const vendor = Keypair.generate();
  const feePayer = Keypair.generate();
  const treasuryId = new Uint8Array(32).fill(9);

  const client = new QuorantaVendorClient({
    connection: new Connection("http://127.0.0.1:8899", "confirmed"),
    treasuryOwner,
    vendor,
    feePayer,
    mint: Keypair.generate().publicKey,
    treasuryId,
    tokenProgramId: TOKEN_2022_PROGRAM_ID,
  });

  assert.equal(client.vendor.publicKey.toBase58(), vendor.publicKey.toBase58());
  assert.equal(client.feePayer.publicKey.toBase58(), feePayer.publicKey.toBase58());
  assert.equal(client.treasuryOwner.toBase58(), treasuryOwner.toBase58());
  assert.equal(
    client.treasury.toBase58(),
    deriveTreasury(treasuryOwner, treasuryId).toBase58()
  );

  assert.equal("owner" in client, false);
  assert.equal("initializeTreasury" in client, false);
  assert.equal("setAgentPolicy" in client, false);
  assert.equal("allowVendor" in client, false);

  assert.equal(typeof client.settleAndSealChannel, "function");
  assert.equal(typeof client.distributeSealedChannel, "function");
});

test("vendor settlement client defaults fee payer to vendor", () => {
  const vendor = Keypair.generate();

  const client = new QuorantaVendorClient({
    connection: new Connection("http://127.0.0.1:8899", "confirmed"),
    treasuryOwner: Keypair.generate().publicKey,
    vendor,
    mint: Keypair.generate().publicKey,
    treasuryId: new Uint8Array(32).fill(8),
  });

  assert.equal(
    client.feePayer.publicKey.toBase58(),
    vendor.publicKey.toBase58()
  );
});

test("vendor rejects a voucher with altered metadata or signed message", () => {
  const agent = Keypair.generate();
  const openedChannel = makeOpenedChannel(50_000_000n);

  const voucher = createSignedChannelVoucher({
    openedChannel,
    agent,
    cumulativeAmount: 12_500_000n,
    expiresAt: BigInt(Math.floor(Date.now() / 1000) + 600),
  });

  assert.doesNotThrow(() =>
    verifySignedChannelVoucher({ openedChannel, voucher })
  );

  assert.throws(
    () => verifySignedChannelVoucher({
      openedChannel,
      voucher: { ...voucher, cumulativeAmount: 13_000_000n },
    }),
    /metadata/
  );

  const alteredMessage = Uint8Array.from(voucher.message);
  alteredMessage[34] ^= 1;

  assert.throws(
    () => verifySignedChannelVoucher({
      openedChannel,
      voucher: { ...voucher, message: alteredMessage },
    }),
    /metadata|signature/
  );

  const alteredSignature = Uint8Array.from(voucher.signature);
  alteredSignature[0] ^= 1;

  assert.throws(
    () => verifySignedChannelVoucher({
      openedChannel,
      voucher: { ...voucher, signature: alteredSignature },
    }),
    /signature/
  );
});
