import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import * as Linking from "expo-linking";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { supabase, supabaseReady } from "../lib/supabase";
import { OrbitalEmblem } from "../components/QuorantaVisuals";

const C = {
  bg: "#070B11",
  panel: "#0D141D",
  border: "#1C2A38",
  white: "#F3F7FC",
  muted: "#96A5B7",
  dim: "#647589",
  cyan: "#56D5E8",
  green: "#54D6A0",
  red: "#F07878"
};

export default function AccessScreen() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [stage, setStage] = useState<"email" | "verify">("email");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (Platform.OS !== "web" || !supabase) return;
    let active = true;

    void supabase.auth.getSession().then(({ data }) => {
      if (active && data.session) router.replace("/(app)" as any);
    });

    return () => { active = false; };
  }, [router]);

  const sendEmailCode = async () => {
    setError("");
    setMessage("");

    if (!supabase || !supabaseReady) {
      setError("Email access is not configured yet. The public Supabase URL and publishable/anon key must be configured for this app.");
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError("Enter a valid email address.");
      return;
    }

    setBusy(true);
    try {
      const { error: authError } = await supabase.auth.signInWithOtp({
        email: normalizedEmail,
        options: { shouldCreateUser: true }
      });

      if (authError) throw authError;

      setEmail(normalizedEmail);
      setStage("verify");
      setMessage("A one-time sign-in code has been sent. Check your email inbox.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send the email code.");
    } finally {
      setBusy(false);
    }
  };

  const verifyEmailCode = async () => {
    setError("");
    setMessage("");

    if (!supabase) {
      setError("Email authentication is not configured.");
      return;
    }

    if (!/^\d{6,8}$/.test(code.trim())) {
      setError("Enter the verification code from your email.");
      return;
    }

    setBusy(true);
    try {
      const { data, error: authError } = await supabase.auth.verifyOtp({
        email: email.trim().toLowerCase(),
        token: code.trim(),
        type: "email"
      });

      if (authError) throw authError;
      if (!data.session) throw new Error("Email verification did not create a session.");

      router.replace("/(app)" as any);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Email verification failed.");
    } finally {
      setBusy(false);
    }
  };

  const continueWithGoogle = async () => {
    setError("");
    setMessage("");

    if (!supabase) {
      setError("Google access requires the Supabase authentication configuration.");
      return;
    }

    setBusy(true);
    try {
      const redirectTo =
        Platform.OS === "web"
          ? `${window.location.origin}/access`
          : Linking.createURL("access");

      const { data, error: authError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo, skipBrowserRedirect: Platform.OS !== "web" }
      });

      if (authError) throw authError;
      if (Platform.OS !== "web" && data.url) {
        await Linking.openURL(data.url);
      } else if (Platform.OS === "web" && data.url) {
        window.location.assign(data.url);
      }
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Google sign-in failed. Check that Google OAuth is enabled in Supabase."
      );
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
          <View style={styles.shell}>
            <View style={styles.header}>
              <Pressable onPress={() => router.replace("/welcome" as any)} style={styles.back}>
                <Ionicons name="arrow-back" size={17} color={C.white} />
              </Pressable>
              <Text style={styles.headerWordmark}>QUORANTA</Text>
              <View style={{ width: 38 }} />
            </View>

            <View style={styles.content}>
              <OrbitalEmblem size={125} />
              <Text style={styles.eyebrow}>SECURE WORKSPACE ACCESS</Text>
              <Text style={styles.title}>Enter Quoranta.</Text>
              <Text style={styles.description}>
                Use your email, a supported identity provider or your Solana wallet.
                Wallet authority is requested separately when a financial action needs it.
              </Text>

              <View style={styles.authCard}>
                <Text style={styles.cardTitle}>Continue with email</Text>
                <Text style={styles.cardDescription}>
                  {stage === "email"
                    ? "We'll send a one-time sign-in code. No wallet address is required."
                    : `Enter the verification code sent to ${email}.`}
                </Text>

                {stage === "email" ? (
                  <>
                    <Text style={styles.fieldLabel}>EMAIL ADDRESS</Text>
                    <TextInput
                      value={email}
                      onChangeText={setEmail}
                      placeholder="you@company.com"
                      placeholderTextColor={C.dim}
                      autoCapitalize="none"
                      autoCorrect={false}
                      keyboardType="email-address"
                      textContentType="emailAddress"
                      editable={!busy}
                      style={styles.input}
                    />
                    <PrimaryButton
                      label="Continue with email"
                      busy={busy}
                      onPress={() => void sendEmailCode()}
                    />
                  </>
                ) : (
                  <>
                    <Text style={styles.fieldLabel}>EMAIL VERIFICATION CODE</Text>
                    <TextInput
                      value={code}
                      onChangeText={setCode}
                      placeholder="Enter the code"
                      placeholderTextColor={C.dim}
                      keyboardType="number-pad"
                      autoComplete="one-time-code"
                      maxLength={8}
                      editable={!busy}
                      style={styles.input}
                    />
                    <PrimaryButton
                      label="Verify and enter Quoranta"
                      busy={busy}
                      onPress={() => void verifyEmailCode()}
                    />
                    <Pressable onPress={() => setStage("email")} style={styles.textAction}>
                      <Text style={styles.textActionText}>Use a different email</Text>
                    </Pressable>
                    <Pressable onPress={() => void sendEmailCode()} style={styles.textAction}>
                      <Text style={styles.textActionText}>Send another code</Text>
                    </Pressable>
                  </>
                )}

                {message ? <Text style={styles.successMessage}>{message}</Text> : null}
                {error ? <Text style={styles.errorMessage}>{error}</Text> : null}

                <View style={styles.divider}>
                  <View style={styles.dividerLine} />
                  <Text style={styles.dividerText}>OR</Text>
                  <View style={styles.dividerLine} />
                </View>

                <Pressable
                  disabled={busy}
                  onPress={() => void continueWithGoogle()}
                  style={({ pressed }) => [styles.providerButton, pressed && { opacity: 0.75 }]}
                >
                  <Ionicons name="logo-google" size={17} color={C.white} />
                  <Text style={styles.providerText}>Continue with Google</Text>
                </Pressable>

                <Pressable
                  disabled={busy}
                  onPress={() => router.push("/auth" as any)}
                  style={({ pressed }) => [styles.providerButton, pressed && { opacity: 0.75 }]}
                >
                  <Ionicons name="wallet-outline" size={18} color={C.cyan} />
                  <Text style={styles.providerText}>Connect Solana wallet</Text>
                </Pressable>
              </View>

              <View style={styles.trustNote}>
                <Ionicons name="shield-checkmark-outline" size={17} color={C.green} />
                <Text style={styles.trustText}>
                  Email sign-in establishes your Quoranta identity. Privileged treasury
                  operations still require the appropriate owner wallet signature.
                </Text>
              </View>

              <Pressable onPress={() => router.replace("/welcome" as any)}>
                <Text style={styles.returnText}>Return to the Quoranta product overview</Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function PrimaryButton({
  label,
  onPress,
  busy
}: {
  label: string;
  onPress: () => void;
  busy: boolean;
}) {
  return (
    <Pressable onPress={onPress} disabled={busy} style={{ borderRadius: 10, overflow: "hidden" }}>
      <LinearGradient colors={["#8D75F0", "#6551C6", "#3C367F"]} style={styles.primary}>
        {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryText}>{label}</Text>}
      </LinearGradient>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  page: { flexGrow: 1, paddingHorizontal: 20, paddingBottom: 35 },
  shell: { width: "100%", maxWidth: 540, alignSelf: "center" },
  header: { minHeight: 65, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: 1, borderColor: C.border },
  back: { width: 38, height: 38, borderRadius: 10, borderWidth: 1, borderColor: C.border, alignItems: "center", justifyContent: "center" },
  headerWordmark: { color: C.white, fontSize: 11, fontWeight: "900", letterSpacing: 2.5 },
  content: { alignItems: "center", paddingTop: 26, gap: 13 },
  eyebrow: { color: C.cyan, fontSize: 9, fontWeight: "900", letterSpacing: 1.6 },
  title: { color: C.white, fontSize: 29, fontWeight: "900", letterSpacing: -0.8, textAlign: "center" },
  description: { color: C.muted, fontSize: 11, lineHeight: 18, textAlign: "center", maxWidth: 430 },
  authCard: { width: "100%", backgroundColor: C.panel, borderWidth: 1, borderColor: C.border, borderRadius: 15, padding: 19, gap: 12, marginTop: 12 },
  cardTitle: { color: C.white, fontSize: 16, fontWeight: "900" },
  cardDescription: { color: C.muted, fontSize: 10, lineHeight: 16 },
  fieldLabel: { color: C.dim, fontSize: 8, fontWeight: "900", letterSpacing: 1.2, marginTop: 5 },
  input: { minHeight: 48, borderRadius: 9, borderWidth: 1, borderColor: C.border, backgroundColor: "#080F17", paddingHorizontal: 13, color: C.white, fontSize: 12 },
  primary: { minHeight: 47, alignItems: "center", justifyContent: "center", paddingHorizontal: 15 },
  primaryText: { color: "#FFFFFF", fontSize: 11, fontWeight: "900" },
  successMessage: { color: C.green, fontSize: 10, lineHeight: 16 },
  errorMessage: { color: C.red, fontSize: 10, lineHeight: 16 },
  textAction: { alignSelf: "flex-start", paddingVertical: 3 },
  textActionText: { color: C.cyan, fontSize: 10, fontWeight: "700" },
  divider: { flexDirection: "row", alignItems: "center", gap: 12, marginVertical: 4 },
  dividerLine: { flex: 1, height: 1, backgroundColor: C.border },
  dividerText: { color: C.dim, fontSize: 8, fontWeight: "900" },
  providerButton: { minHeight: 46, borderRadius: 9, borderWidth: 1, borderColor: C.border, backgroundColor: "#101A25", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 11 },
  providerText: { color: C.white, fontSize: 10, fontWeight: "800" },
  trustNote: { flexDirection: "row", alignItems: "flex-start", gap: 10, borderWidth: 1, borderColor: "#254B3B", backgroundColor: "#0D1E18", borderRadius: 10, padding: 13 },
  trustText: { flex: 1, color: C.muted, fontSize: 9, lineHeight: 15 },
  returnText: { color: C.dim, fontSize: 9, textDecorationLine: "underline", paddingVertical: 8 }
});
