import React from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { MobileWalletProvider } from "@wallet-ui/react-native-web3js";

const endpoint =
  process.env.EXPO_PUBLIC_SOLANA_RPC_URL ??
  "https://api.devnet.solana.com";

const chain = (
  process.env.EXPO_PUBLIC_SOLANA_CHAIN ?? "solana:devnet"
) as any;

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <MobileWalletProvider
        chain={chain}
        endpoint={endpoint}
        identity={{
          name: "Quoranta",
          uri: "https://github.com/Vicgrace01"
        }}
      >
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: "#070710" },
            animation: "fade_from_bottom",
            gestureEnabled: true
          }}
        />
      </MobileWalletProvider>
    </SafeAreaProvider>
  );
}
