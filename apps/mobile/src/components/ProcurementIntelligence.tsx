import React, { useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Q_COLORS } from "./QuorantaVisuals";

type ProcurementResult = {
  id: string;
  title: string;
  url: string;
  domain: string;
  description: string;
  evidenceText: string;
  priceEvidence: string[];
  contentBasis: "full_page_markdown" | "search_description";
  priceSignal: "EXPLICIT_RATE" | "NO_RATE_EXTRACTED";
};

type ProcurementResponse = {
  requestId: string;
  provider: string;
  query: string;
  retrievedAt: string;
  resultCount: number;
  results: ProcurementResult[];
  cacheHit: boolean;
  cacheAgeMs: number;
  disclaimer: string;
};

type ProviderFact = {
  field: string;
  value: string;
  productLabel?: string;
  evidenceQuote: string;
  evidenceStatus: "SOURCE_VERIFIED";
  extractionMethod?: string;
};

type ProviderEvaluation = {
  requestId: string;
  provider: string;
  providerName: string;
  pageTitle: string;
  sourceUrl: string;
  retrievedAt: string;
  serviceSummary: string;
  rateStatus: "VERIFIED_RATE_FOUND" | "NO_VERIFIED_RATE";
  facts: ProviderFact[];
  verifiedFactCount: number;
  discardedFactCount: number;
  cacheHit: boolean;
  cacheAgeMs: number;
  disclaimer: string;
};

const COMPARISON_FIELDS = [
  { key: "gpu_model", label: "GPU model" },
  { key: "memory", label: "Memory" },
  { key: "price", label: "Published rate" },
  { key: "billing_interval", label: "Billing interval" },
  { key: "region", label: "Region" },
  { key: "availability", label: "Availability" },
  { key: "commitment", label: "Commitment" },
  { key: "terms", label: "Terms" }
] as const;

function formatCacheStatus(cacheHit: boolean, ageMs: number): string {
  if (!cacheHit) return "FRESH";

  const seconds = Math.max(0, Math.floor(ageMs / 1000));

  if (seconds < 60) return `CACHED · ${seconds}s ago`;

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `CACHED · ${minutes}m ago`;

  return `CACHED · ${Math.floor(minutes / 60)}h ago`;
}

const API_BASE_URL = Platform.OS === "web"
  ? ""
  : (process.env.EXPO_PUBLIC_QUORANTA_WEB_URL ?? "").trim().replace(/\/+$/, "");
const PROCUREMENT_API_BASE = `${API_BASE_URL}/api/procurement`;

export default function ProcurementIntelligence() {
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [response, setResponse] = useState<ProcurementResponse | null>(null);
  const [evaluations, setEvaluations] = useState<Record<string, ProviderEvaluation>>({});
  const [evaluatingId, setEvaluatingId] = useState<string | null>(null);
  const [selectedForCompare, setSelectedForCompare] = useState<string[]>([]);

  const runSearch = async () => {
    const cleanQuery = query.trim();

    if (cleanQuery.length < 3) {
      setError("Describe the service you want to procure.");
      return;
    }

    if (Platform.OS !== "web" && !API_BASE_URL) {
      setError(
        "Set EXPO_PUBLIC_QUORANTA_WEB_URL to the deployed Quoranta web URL and rebuild the native app."
      );
      return;
    }

    setSearching(true);
    setError("");
    setNotice("");
    setResponse(null);
    setEvaluations({});
    setSelectedForCompare([]);

    try {
      const result = await fetch(`${PROCUREMENT_API_BASE}/search`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: cleanQuery,
          region: "Nigeria and global providers",
        }),
      });

      const payload = await result.json().catch(() => null);

      if (!result.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : `Procurement API returned HTTP ${result.status}.`
        );
      }

      if (!Array.isArray(payload?.results)) {
        throw new Error("The procurement service returned an invalid response.");
      }

      setResponse(payload as ProcurementResponse);

      if (payload.results.length === 0) {
        setNotice("No sources were returned. Try a more specific search.");
      }
    } catch (caught) {
      const message = caught instanceof Error
        ? caught.message
        : "Unable to search provider pages.";

      setError(
        message.includes("Network request failed")
          ? `Cannot reach the Quoranta procurement gateway. Check the web service deployment and connectivity.`
          : message
      );
    } finally {
      setSearching(false);
    }
  };

  const evaluateProvider = async (item: ProcurementResult) => {
    if (Platform.OS !== "web" && !API_BASE_URL) {
      setError("Set EXPO_PUBLIC_QUORANTA_WEB_URL to the deployed Quoranta web URL.");
      return;
    }

    setEvaluatingId(item.id);
    setError("");

    try {
      const result = await fetch(`${PROCUREMENT_API_BASE}/evaluate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: item.url,
          context: response?.query ?? query.trim()
        })
      });

      const payload = await result.json().catch(() => null);

      if (!result.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : `Provider extraction returned HTTP ${result.status}.`
        );
      }

      if (!Array.isArray(payload?.facts)) {
        throw new Error("The extraction service returned an invalid fact list.");
      }

      const evaluation = payload as ProviderEvaluation;

      setEvaluations(current => ({
        ...current,
        [item.id]: evaluation
      }));

      // Keep the comparison compact: at most three evaluated providers.
      setSelectedForCompare(current => {
        if (current.includes(item.id) || current.length >= 3) {
          return current;
        }
        return [...current, item.id];
      });
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Unable to extract this provider page."
      );
    } finally {
      setEvaluatingId(null);
    }
  };

  const toggleCompare = (id: string) => {
    setSelectedForCompare(current => {
      if (current.includes(id)) {
        return current.filter(value => value !== id);
      }
      if (current.length >= 3) {
        setNotice("Comparison is limited to three providers at a time.");
        return current;
      }
      return [...current, id];
    });
  };

  const comparisonEvaluations = selectedForCompare
    .map(id => evaluations[id])
    .filter((item): item is ProviderEvaluation => Boolean(item));

  const openSource = async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      setError("Could not open the source page on this device.");
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={styles.headerIcon}>
          <Ionicons name="search-outline" size={20} color={Q_COLORS.violetBright} />
        </View>
        <View style={styles.headerCopy}>
          <Text style={styles.eyebrow}>AGENT TOOL · LIVE WEB RESEARCH</Text>
          <Text style={styles.title}>Procurement intelligence</Text>
        </View>
        <View style={styles.providerTag}>
          <Text style={styles.providerTagText}>FIRECRAWL</Text>
        </View>
      </View>

      <Text style={styles.description}>
        Discover service providers, inspect their published pages and compare
        price evidence before committing treasury funds.
      </Text>

      <Text style={styles.fieldLabel}>WHAT DOES THE AGENT NEED?</Text>
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder="e.g. GPU compute with hourly pricing and 24GB VRAM"
        placeholderTextColor={Q_COLORS.dim}
        multiline
        maxLength={MAX_QUERY_LENGTH}
        style={styles.queryInput}
        editable={!searching}
        textAlignVertical="top"
      />

      <View style={styles.actionRow}>
        <Text style={styles.characterCount}>{query.length}/240</Text>
        <Pressable
          onPress={() => void runSearch()}
          disabled={searching || query.trim().length < 3}
          style={({ pressed }) => [
            styles.searchButton,
            (searching || query.trim().length < 3) && styles.searchDisabled,
            pressed && { opacity: 0.8 },
          ]}
        >
          {searching ? (
            <ActivityIndicator color="#FFFFFF" size="small" />
          ) : (
            <>
              <Ionicons name="scan-outline" size={15} color="#FFFFFF" />
              <Text style={styles.searchButtonText}>Find providers</Text>
            </>
          )}
        </Pressable>
      </View>

      {searching ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator color={Q_COLORS.green} />
          <Text style={styles.loadingText}>
            Searching the web and extracting source pages…
          </Text>
        </View>
      ) : null}

      {error ? (
        <View style={styles.errorBox}>
          <Ionicons name="alert-circle-outline" size={17} color={Q_COLORS.red} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      {notice ? <Text style={styles.notice}>{notice}</Text> : null}

      {response ? (
        <View style={styles.resultsWrap}>
          <View style={styles.resultsHeading}>
            <View>
              <Text style={styles.resultsTitle}>Research results</Text>
              <Text style={styles.resultsMeta}>
                {response.resultCount} sources · {response.provider} ·{" "}
                {new Date(response.retrievedAt).toLocaleTimeString()}
              </Text>
            </View>
            {response.cacheHit ? (
              <View style={styles.cacheTag}>
                <Text style={styles.cacheTagText}>
                  {formatCacheStatus(response.cacheHit, response.cacheAgeMs)}
                </Text>
              </View>
            ) : (
              <View style={styles.liveTag}>
                <View style={styles.liveDot} />
                <Text style={styles.liveText}>FRESH</Text>
              </View>
            )}
          </View>

          {response.results.map((item) => (
            <View key={item.id} style={styles.resultCard}>
              <View style={styles.resultTop}>
                <View style={styles.sourceIcon}>
                  <Ionicons name="globe-outline" size={16} color={Q_COLORS.green} />
                </View>
                <View style={styles.sourceCopy}>
                  <Text style={styles.sourceTitle} numberOfLines={2}>
                    {item.title}
                  </Text>
                  <Text style={styles.domain}>{item.domain}</Text>
                </View>
                <View style={[
                  styles.evidenceTag,
                  item.priceEvidence.length > 0
                    ? styles.priceFoundTag
                    : styles.priceMissingTag,
                ]}>
                  <Text style={[
                    styles.evidenceTagText,
                    item.priceEvidence.length > 0
                      ? styles.priceFoundText
                      : styles.priceMissingText,
                  ]}>
                    {item.priceEvidence.length > 0 ? "RATE FOUND" : "NO RATE"}
                  </Text>
                </View>
              </View>

              <Text style={styles.evidenceLabel}>
                {item.priceEvidence.length > 0
                  ? "PRICE EVIDENCE FROM SOURCE"
                  : "SOURCE EXCERPT"}
              </Text>
              <Text style={styles.evidenceText}>
                {item.evidenceText || item.description || "No readable page excerpt returned."}
              </Text>

              <View style={styles.contentBasis}>
                <Ionicons
                  name={item.contentBasis === "full_page_markdown"
                    ? "document-text-outline"
                    : "information-circle-outline"}
                  size={12}
                  color={Q_COLORS.dim}
                />
                <Text style={styles.contentBasisText}>
                  {item.contentBasis === "full_page_markdown"
                    ? "Full page content retrieved"
                    : "Search description only"}
                </Text>
              </View>

              <Pressable
                style={styles.sourceButton}
                onPress={() => void openSource(item.url)}
              >
                <Text style={styles.sourceButtonText}>Inspect original source</Text>
                <Ionicons name="open-outline" size={14} color={Q_COLORS.green} />
              </Pressable>

              <Pressable
                style={styles.extractButton}
                disabled={evaluatingId !== null}
                onPress={() => void evaluateProvider(item)}
              >
                {evaluatingId === item.id ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Ionicons name="document-text-outline" size={15} color="#FFFFFF" />
                )}
                <Text style={styles.extractButtonText}>
                  {evaluatingId === item.id
                    ? "Extracting source facts…"
                    : evaluations[item.id]
                      ? "Check cache / extract if stale"
                      : "Extract specs, rates & terms"}
                </Text>
                <Text style={styles.extractCreditNote}>
                  {evaluations[item.id]?.cacheHit
                    ? "CACHE HIT · NO API CALL"
                    : "CACHE-AWARE · MAY REUSE RESULT"}
                </Text>
              </Pressable>

              {evaluations[item.id] ? (
                <View style={styles.evaluationBox}>
                  <View style={styles.evaluationHeading}>
                    <Text style={styles.evaluationProvider}>
                      {evaluations[item.id].providerName}
                    </Text>
                    <Text style={[
                      styles.evaluationRate,
                      evaluations[item.id].rateStatus === "VERIFIED_RATE_FOUND"
                        ? styles.evaluationRateFound
                        : styles.evaluationRateMissing
                    ]}>
                      {evaluations[item.id].rateStatus === "VERIFIED_RATE_FOUND"
                        ? "VERIFIED RATE"
                        : "NO VERIFIED RATE"}
                    </Text>
                  </View>

                  <View style={styles.cacheMetaRow}>
                    <Text style={[
                      styles.cacheMetaText,
                      evaluations[item.id].cacheHit
                        ? styles.cacheMetaCached
                        : styles.cacheMetaFresh
                    ]}>
                      {formatCacheStatus(
                        evaluations[item.id].cacheHit,
                        evaluations[item.id].cacheAgeMs
                      )}
                    </Text>
                    <Text style={styles.cacheSourceTime}>
                      SOURCE RETRIEVED ·{" "}
                      {new Date(
                        evaluations[item.id].retrievedAt
                      ).toLocaleTimeString()}
                    </Text>
                  </View>

                  {evaluations[item.id].serviceSummary ? (
                    <View>
                      <Text style={styles.factLabel}>PAGE SUMMARY · MODEL GENERATED</Text>
                      <Text style={styles.factValue}>
                        {evaluations[item.id].serviceSummary}
                      </Text>
                    </View>
                  ) : null}

                  <Text style={styles.factLabel}>
                    SOURCE-VERIFIED FACTS · {evaluations[item.id].verifiedFactCount}
                  </Text>

                  {evaluations[item.id].facts.length > 0 ? (
                    evaluations[item.id].facts.map((fact, index) => (
                      <View key={`${item.id}-${fact.field}-${index}`} style={styles.factRow}>
                        <Text style={styles.factField}>
                          {[
                            fact.field.replace(/_/g, " ").toUpperCase(),
                            fact.productLabel
                          ].filter(Boolean).join(" · ")}
                        </Text>
                        <Text style={styles.factValue}>{fact.value}</Text>
                        <Text style={styles.factQuote}>
                          “{fact.evidenceQuote}”
                        </Text>
                      </View>
                    ))
                  ) : (
                    <Text style={styles.noFacts}>
                      No structured facts could be verified against the retrieved page.
                    </Text>
                  )}

                  {evaluations[item.id].discardedFactCount > 0 ? (
                    <Text style={styles.discardedFacts}>
                      Withheld {evaluations[item.id].discardedFactCount} unsupported extracted claim(s).
                    </Text>
                  ) : null}

                  <Pressable
                    style={styles.compareSelectButton}
                    onPress={() => toggleCompare(item.id)}
                  >
                    <Ionicons
                      name={selectedForCompare.includes(item.id)
                        ? "checkbox"
                        : "square-outline"}
                      size={15}
                      color={Q_COLORS.green}
                    />
                    <Text style={styles.compareSelectText}>
                      {selectedForCompare.includes(item.id)
                        ? "Selected for comparison"
                        : "Add to provider comparison"}
                    </Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          ))}


          {comparisonEvaluations.length >= 2 ? (
            <View style={styles.comparisonBox}>
              <View style={styles.comparisonHeader}>
                <View>
                  <Text style={styles.comparisonTitle}>Provider comparison</Text>
                  <Text style={styles.comparisonMeta}>
                    {comparisonEvaluations.length} providers · source-verified facts only
                  </Text>
                </View>
                <Ionicons name="git-compare-outline" size={20} color={Q_COLORS.green} />
              </View>

              <Text style={styles.comparisonNote}>
                Missing information is shown as “Not evidenced”. Prices are not converted
                or ranked unless the source provides comparable billing units.
              </Text>

              {comparisonEvaluations.map((evaluation) => (
                <View key={evaluation.requestId} style={styles.comparisonProvider}>
                  <View style={styles.comparisonProviderHeader}>
                    <Text style={styles.comparisonProviderName}>
                      {evaluation.providerName}
                    </Text>
                    <Pressable onPress={() => void openSource(evaluation.sourceUrl)}>
                      <Ionicons name="open-outline" size={15} color={Q_COLORS.green} />
                    </Pressable>
                  </View>

                  {COMPARISON_FIELDS.map((field) => {
                    const values = evaluation.facts
                      .filter(fact => fact.field === field.key)
                      .map(fact =>
                        fact.productLabel
                          ? `${fact.productLabel}: ${fact.value}`
                          : fact.value
                      );

                    return (
                      <View key={field.key} style={styles.comparisonRow}>
                        <Text style={styles.comparisonField}>{field.label}</Text>
                        <Text style={styles.comparisonValue}>
                          {values.length ? values.join(" · ") : "Not evidenced"}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              ))}
            </View>
          ) : comparisonEvaluations.length === 1 ? (
            <Text style={styles.comparisonHint}>
              One provider evaluated. Extract another provider to compare offers side by side.
            </Text>
          ) : null}

          <Text style={styles.disclaimer}>
            {response.disclaimer}
          </Text>
        </View>
      ) : null}

      <View style={styles.guardrail}>
        <Ionicons name="shield-checkmark-outline" size={16} color={Q_COLORS.green} />
        <Text style={styles.guardrailText}>
          Discovery only. Search results are not verified vendors or binding
          quotes. The owner must verify and allowlist a provider before a
          payment channel can be opened. No funds move during research.
        </Text>
      </View>
    </View>
  );
}

const MAX_QUERY_LENGTH = 240;

const styles = StyleSheet.create({
  container: {
    padding: 17,
    gap: 13,
    borderWidth: 1,
    borderColor: "#493263",
    borderRadius: 19,
    backgroundColor: Q_COLORS.surface,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  headerIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: "#211936",
    alignItems: "center",
    justifyContent: "center",
  },
  headerCopy: {
    flex: 1,
    gap: 4,
  },
  eyebrow: {
    color: Q_COLORS.violetBright,
    fontSize: 7,
    fontWeight: "900",
    letterSpacing: 1,
  },
  title: {
    color: Q_COLORS.white,
    fontSize: 15,
    fontWeight: "900",
  },
  providerTag: {
    backgroundColor: "#10261F",
    borderWidth: 1,
    borderColor: "#28674E",
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
  },
  providerTagText: {
    color: Q_COLORS.green,
    fontSize: 7,
    fontWeight: "900",
    letterSpacing: 0.7,
  },
  description: {
    color: Q_COLORS.muted,
    fontSize: 10,
    lineHeight: 17,
  },
  fieldLabel: {
    color: Q_COLORS.dim,
    fontSize: 8,
    fontWeight: "900",
    letterSpacing: 0.9,
  },
  queryInput: {
    minHeight: 83,
    maxHeight: 130,
    borderWidth: 1,
    borderColor: Q_COLORS.border,
    borderRadius: 12,
    backgroundColor: Q_COLORS.background,
    color: Q_COLORS.white,
    padding: 12,
    fontSize: 11,
    lineHeight: 17,
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  characterCount: {
    color: Q_COLORS.dim,
    fontSize: 8,
  },
  searchButton: {
    minHeight: 43,
    borderRadius: 11,
    paddingHorizontal: 15,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: Q_COLORS.violet,
  },
  searchDisabled: {
    opacity: 0.45,
  },
  searchButtonText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "900",
  },
  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 11,
    borderRadius: 10,
    backgroundColor: Q_COLORS.background,
  },
  loadingText: {
    flex: 1,
    color: Q_COLORS.muted,
    fontSize: 9,
  },
  errorBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 11,
    backgroundColor: "#321F23",
    borderWidth: 1,
    borderColor: "#633544",
    borderRadius: 11,
  },
  errorText: {
    flex: 1,
    color: "#FF9AAD",
    fontSize: 9,
    lineHeight: 15,
  },
  notice: {
    color: Q_COLORS.muted,
    fontSize: 9,
  },
  resultsWrap: {
    gap: 10,
  },
  resultsHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 5,
  },
  resultsTitle: {
    color: Q_COLORS.white,
    fontSize: 13,
    fontWeight: "900",
  },
  resultsMeta: {
    color: Q_COLORS.dim,
    fontSize: 8,
    marginTop: 4,
  },
  liveTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: "#10261F",
  },
  liveDot: {
    height: 6,
    width: 6,
    borderRadius: 4,
    backgroundColor: Q_COLORS.green,
  },
  liveText: {
    color: Q_COLORS.green,
    fontSize: 7,
    fontWeight: "900",
  },
  resultCard: {
    padding: 12,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: Q_COLORS.border,
    backgroundColor: Q_COLORS.background,
    gap: 9,
  },
  resultTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  sourceIcon: {
    height: 32,
    width: 32,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#10261F",
  },
  sourceCopy: {
    flex: 1,
    gap: 4,
  },
  sourceTitle: {
    color: Q_COLORS.white,
    fontSize: 10,
    lineHeight: 15,
    fontWeight: "800",
  },
  domain: {
    color: Q_COLORS.dim,
    fontSize: 8,
  },
  evidenceTag: {
    paddingHorizontal: 7,
    paddingVertical: 5,
    borderRadius: 7,
  },
  priceFoundTag: {
    backgroundColor: "#10261F",
  },
  priceMissingTag: {
    backgroundColor: "#252332",
  },
  evidenceTagText: {
    fontSize: 6,
    fontWeight: "900",
    letterSpacing: 0.4,
  },
  priceFoundText: {
    color: Q_COLORS.green,
  },
  priceMissingText: {
    color: Q_COLORS.muted,
  },
  evidenceLabel: {
    color: Q_COLORS.violetBright,
    fontSize: 7,
    fontWeight: "900",
    letterSpacing: 0.7,
  },
  evidenceText: {
    color: Q_COLORS.muted,
    fontSize: 9,
    lineHeight: 15,
  },
  contentBasis: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  contentBasisText: {
    color: Q_COLORS.dim,
    fontSize: 7,
  },
  sourceButton: {
    minHeight: 35,
    borderTopWidth: 1,
    borderTopColor: Q_COLORS.border,
    paddingTop: 9,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  sourceButtonText: {
    color: Q_COLORS.green,
    fontSize: 9,
    fontWeight: "800",
  },

  extractButton: {
    minHeight: 42,
    borderRadius: 10,
    paddingHorizontal: 11,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: Q_COLORS.violet,
  },
  extractButtonText: {
    color: "#FFFFFF",
    fontSize: 9,
    fontWeight: "900",
    flex: 1,
  },
  extractCreditNote: {
    color: "#E1D4FF",
    fontSize: 7,
    fontWeight: "800",
  },
  evaluationBox: {
    padding: 11,
    borderRadius: 11,
    backgroundColor: "#171326",
    borderWidth: 1,
    borderColor: "#493263",
    gap: 10,
  },
  evaluationHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  evaluationProvider: {
    flex: 1,
    color: Q_COLORS.white,
    fontSize: 11,
    fontWeight: "900",
  },
  evaluationRate: {
    fontSize: 7,
    fontWeight: "900",
    letterSpacing: 0.4,
  },
  evaluationRateFound: {
    color: Q_COLORS.green,
  },
  evaluationRateMissing: {
    color: Q_COLORS.muted,
  },
  factLabel: {
    color: Q_COLORS.violetBright,
    fontSize: 7,
    fontWeight: "900",
    letterSpacing: 0.7,
  },
  factRow: {
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: Q_COLORS.border,
    gap: 4,
  },
  factField: {
    color: Q_COLORS.dim,
    fontSize: 7,
    fontWeight: "900",
    letterSpacing: 0.7,
  },
  factValue: {
    color: Q_COLORS.white,
    fontSize: 10,
    fontWeight: "800",
    lineHeight: 16,
  },
  factQuote: {
    color: Q_COLORS.muted,
    fontSize: 8,
    lineHeight: 13,
    fontStyle: "italic",
  },
  noFacts: {
    color: Q_COLORS.muted,
    fontSize: 9,
    lineHeight: 15,
  },
  discardedFacts: {
    color: "#E6BC76",
    fontSize: 8,
    lineHeight: 13,
  },
  compareSelectButton: {
    minHeight: 36,
    borderTopWidth: 1,
    borderTopColor: Q_COLORS.border,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingTop: 7,
  },
  compareSelectText: {
    color: Q_COLORS.green,
    fontSize: 9,
    fontWeight: "800",
  },
  comparisonBox: {
    padding: 13,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: "#28674E",
    backgroundColor: "#10241D",
    gap: 12,
  },
  comparisonHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  comparisonTitle: {
    color: Q_COLORS.white,
    fontSize: 13,
    fontWeight: "900",
  },
  comparisonMeta: {
    color: Q_COLORS.green,
    fontSize: 8,
    marginTop: 4,
  },
  comparisonNote: {
    color: Q_COLORS.muted,
    fontSize: 8,
    lineHeight: 14,
  },
  comparisonProvider: {
    padding: 10,
    borderRadius: 10,
    backgroundColor: Q_COLORS.background,
    gap: 9,
  },
  comparisonProviderHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: 7,
    borderBottomWidth: 1,
    borderBottomColor: Q_COLORS.border,
  },
  comparisonProviderName: {
    color: Q_COLORS.white,
    fontSize: 10,
    fontWeight: "900",
  },
  comparisonRow: {
    gap: 3,
  },
  comparisonField: {
    color: Q_COLORS.dim,
    fontSize: 7,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  comparisonValue: {
    color: Q_COLORS.white,
    fontSize: 9,
    lineHeight: 14,
  },
  comparisonHint: {
    color: Q_COLORS.muted,
    fontSize: 8,
    lineHeight: 13,
  },
  disclaimer: {
    color: Q_COLORS.dim,
    fontSize: 8,
    lineHeight: 13,
  },
  guardrail: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 11,
    borderRadius: 11,
    backgroundColor: "#10241D",
    borderWidth: 1,
    borderColor: "#28674E",
  },
  guardrailText: {
    flex: 1,
    color: Q_COLORS.muted,
    fontSize: 8,
    lineHeight: 14,
  },

  cacheTag: {
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 7,
    backgroundColor: "#252333",
    borderWidth: 1,
    borderColor: "#4D4860",
  },
  cacheTagText: {
    color: "#D7C5FF",
    fontSize: 7,
    fontWeight: "900",
    letterSpacing: 0.4,
  },
  cacheMetaRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },
  cacheMetaText: {
    fontSize: 7,
    fontWeight: "900",
    letterSpacing: 0.4,
  },
  cacheMetaCached: {
    color: "#D7C5FF",
  },
  cacheMetaFresh: {
    color: Q_COLORS.green,
  },
  cacheSourceTime: {
    color: Q_COLORS.dim,
    fontSize: 7,
    fontWeight: "700",
  },

});
