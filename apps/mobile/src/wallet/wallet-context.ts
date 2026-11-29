import { createContext, useContext } from "react";
import type {
  Connection,
  PublicKey,
  Transaction,
  VersionedTransaction,
} from "@solana/web3.js";

export type QuorantaAccount = {
  publicKey: PublicKey;
  address: string;
};

export type QuorantaWallet = {
  account: QuorantaAccount | null;
  connect: () => Promise<QuorantaAccount>;
  disconnect: () => Promise<void>;
  connection: Connection;
  signTransaction: (
    transaction: Transaction | VersionedTransaction
  ) => Promise<Transaction | VersionedTransaction>;
  signTransactions: (
    transactions: Array<Transaction | VersionedTransaction>
  ) => Promise<Array<Transaction | VersionedTransaction>>;
  signMessages: (message: Uint8Array) => Promise<Uint8Array>;
};

export const QuorantaWalletContext =
  createContext<QuorantaWallet | null>(null);

export function useQuorantaWallet(): QuorantaWallet {
  const wallet = useContext(QuorantaWalletContext);

  if (!wallet) {
    throw new Error("QuorantaWalletProvider is missing.");
  }

  return wallet;
}
