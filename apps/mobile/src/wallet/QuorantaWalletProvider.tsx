import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Platform } from "react-native";
import {
  Connection,
  PublicKey,
  type Transaction,
  type VersionedTransaction,
} from "@solana/web3.js";
import {
  MobileWalletProvider,
  useMobileWallet,
} from "@wallet-ui/react-native-web3js";

import {
  QuorantaWalletContext,
  type QuorantaAccount,
  type QuorantaWallet,
} from "./wallet-context";

type Props = {
  children: ReactNode;
  chain: any;
  endpoint: string;
};

type InjectedProvider = {
  publicKey?: any;
  isConnected?: boolean;
  connect: () => Promise<{ publicKey?: any } | void>;
  disconnect?: () => Promise<void>;
  signTransaction: (tx: any) => Promise<any>;
  signAllTransactions?: (txs: any[]) => Promise<any[]>;
  signMessage?: (
    message: Uint8Array,
    display?: "utf8" | "hex"
  ) => Promise<Uint8Array | { signature: Uint8Array }>;
  on?: (event: string, callback: (...args: any[]) => void) => void;
  off?: (event: string, callback: (...args: any[]) => void) => void;
  removeListener?: (
    event: string,
    callback: (...args: any[]) => void
  ) => void;
};

function publicKeyString(value: any): string {
  if (typeof value === "string") return value;
  if (typeof value?.toBase58 === "function") return value.toBase58();
  if (typeof value?.toString === "function") {
    const result = value.toString();
    if (result && result !== "[object Object]") return result;
  }
  throw new Error("The wallet did not provide a valid Solana public key.");
}

function normalizeAccount(value: any): QuorantaAccount {
  const publicKey = new PublicKey(publicKeyString(value?.publicKey ?? value));
  return { publicKey, address: publicKey.toBase58() };
}

function detectBrowserWallet(): InjectedProvider | null {
  if (typeof window === "undefined") return null;

  const browser = window as any;

  const candidates = [
    browser.phantom?.solana,
    browser.solflare,
    browser.solana,
  ];

  return candidates.find(
    (candidate: any) =>
      candidate &&
      typeof candidate.connect === "function" &&
      typeof candidate.signTransaction === "function"
  ) ?? null;
}

function BrowserWalletProvider({
  children,
  endpoint,
}: {
  children: ReactNode;
  endpoint: string;
}) {
  const providerRef = useRef<InjectedProvider | null>(null);
  const [address, setAddress] = useState<string | null>(null);

  const connection = useMemo(
    () => new Connection(endpoint, "confirmed"),
    [endpoint]
  );

  useEffect(() => {
    const provider = detectBrowserWallet();
    if (!provider) return;

    providerRef.current = provider;

    const setAccount = (value?: any) => {
      const key = value ?? provider.publicKey;
      if (!key) {
        setAddress(null);
        return;
      }

      try {
        setAddress(new PublicKey(publicKeyString(key)).toBase58());
      } catch {
        setAddress(null);
      }
    };

    const onConnect = (value?: any) => setAccount(value);
    const onAccountChanged = (value?: any) => setAccount(value);
    const onDisconnect = () => setAddress(null);

    provider.on?.("connect", onConnect);
    provider.on?.("accountChanged", onAccountChanged);
    provider.on?.("disconnect", onDisconnect);

    if (provider.isConnected && provider.publicKey) {
      setAccount(provider.publicKey);
    }

    return () => {
      const remove = provider.off ?? provider.removeListener;
      remove?.call(provider, "connect", onConnect);
      remove?.call(provider, "accountChanged", onAccountChanged);
      remove?.call(provider, "disconnect", onDisconnect);
    };
  }, []);

  const connect = useCallback(async (): Promise<QuorantaAccount> => {
    const provider = detectBrowserWallet();

    if (!provider) {
      throw new Error(
        "No compatible Solana browser wallet detected. Install and unlock Phantom or Solflare, then retry."
      );
    }

    providerRef.current = provider;

    const result = await provider.connect();
    const rawKey = result?.publicKey ?? provider.publicKey;

    if (!rawKey) {
      throw new Error("Wallet connected without returning a public key.");
    }

    const account = normalizeAccount(rawKey);
    setAddress(account.address);
    return account;
  }, []);

  const disconnect = useCallback(async () => {
    const provider = providerRef.current ?? detectBrowserWallet();

    if (provider?.disconnect) {
      await provider.disconnect();
    }

    setAddress(null);
  }, []);

  const signTransaction = useCallback(async (
    transaction: Transaction | VersionedTransaction
  ) => {
    const provider = providerRef.current ?? detectBrowserWallet();

    if (!provider?.publicKey) {
      throw new Error("Connect your wallet before signing.");
    }

    return await provider.signTransaction(transaction);
  }, []);

  const signTransactions = useCallback(async (
    transactions: Array<Transaction | VersionedTransaction>
  ) => {
    const provider = providerRef.current ?? detectBrowserWallet();

    if (!provider?.publicKey) {
      throw new Error("Connect your wallet before signing.");
    }

    if (provider.signAllTransactions) {
      return await provider.signAllTransactions(transactions);
    }

    const signed = [];
    for (const transaction of transactions) {
      signed.push(await provider.signTransaction(transaction));
    }
    return signed;
  }, []);

  const signMessages = useCallback(async (message: Uint8Array) => {
    const provider = providerRef.current ?? detectBrowserWallet();

    if (!provider?.publicKey || !provider.signMessage) {
      throw new Error("The connected browser wallet does not support message signing.");
    }

    const result = await provider.signMessage(message, "hex");
    const rawSignature = (result as any)?.signature ?? result;
    const signature = rawSignature instanceof Uint8Array
      ? rawSignature
      : Uint8Array.from(rawSignature as ArrayLike<number>);

    if (signature.length !== 64) {
      throw new Error("The wallet returned an invalid Ed25519 signature.");
    }

    // Match the Mobile Wallet Adapter response expected by Quoranta's
    // signed-voucher verification flow: original message + 64-byte signature.
    const response = new Uint8Array(message.length + signature.length);
    response.set(message, 0);
    response.set(signature, message.length);
    return response;
  }, []);

  const account = useMemo(
    () => address
      ? { publicKey: new PublicKey(address), address }
      : null,
    [address]
  );

  const value = useMemo<QuorantaWallet>(() => ({
    account,
    connect,
    disconnect,
    connection,
    signTransaction,
    signTransactions,
    signMessages,
  }), [
    account, connect, disconnect, connection,
    signTransaction, signTransactions, signMessages,
  ]);

  return (
    <QuorantaWalletContext.Provider value={value}>
      {children}
    </QuorantaWalletContext.Provider>
  );
}

function NativeWalletBridge({ children }: { children: ReactNode }) {
  const wallet = useMobileWallet();

  const account = useMemo(
    () => wallet.account
      ? normalizeAccount(wallet.account)
      : null,
    [wallet.account]
  );

  const connect = useCallback(async () => {
    const connected = await wallet.connect();
    return normalizeAccount(connected);
  }, [wallet.connect]);

  const value = useMemo<QuorantaWallet>(() => ({
    account,
    connect,
    disconnect: wallet.disconnect,
    connection: wallet.connection,
    signTransaction: wallet.signTransaction as QuorantaWallet["signTransaction"],
    signTransactions: wallet.signTransactions as QuorantaWallet["signTransactions"],
    signMessages: wallet.signMessages as QuorantaWallet["signMessages"],
  }), [account, connect, wallet]);

  return (
    <QuorantaWalletContext.Provider value={value}>
      {children}
    </QuorantaWalletContext.Provider>
  );
}

export default function QuorantaWalletProvider({
  children,
  chain,
  endpoint,
}: Props) {
  if (Platform.OS === "web") {
    return (
      <BrowserWalletProvider endpoint={endpoint}>
        {children}
      </BrowserWalletProvider>
    );
  }

  return (
    <MobileWalletProvider
      chain={chain}
      endpoint={endpoint}
      identity={{
        name: "Quoranta",
        uri: "https://github.com/Vicgrace01",
      }}
    >
      <NativeWalletBridge>{children}</NativeWalletBridge>
    </MobileWalletProvider>
  );
}
