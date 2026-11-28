import { createGeminiModel } from "../services/agent-runtime/gemini.mjs";
import { createAutonomousAgent } from "../services/agent-runtime/agent.mjs";

const apiKey = process.env.GEMINI_API_KEY;
const modelName =
  process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";

const fallbackModelNames = (
  process.env.GEMINI_FALLBACK_MODELS ?? "gemini-3.1-flash-lite"
)
  .split(",")
  .map(name => name.trim())
  .filter(Boolean);

if (!apiKey) {
  throw new Error(
    "GEMINI_API_KEY is missing. Configure $HOME/.quoranta-gemini.env."
  );
}

// This smoke test deliberately exposes exactly one synthetic read-only tool.
// It has no RPC connection, signing key, vendor data or payment handler.
const model = createGeminiModel({
  apiKey,
  model: modelName,
  fallbackModels: fallbackModelNames,
  maxOutputTokens: 1_000,
  temperature: 0.2
});

let toolInvocations = 0;

const agent = createAutonomousAgent({
  model,
  maxTurns: 4,
  maxToolCalls: 1,
  toolHandlers: {
    list_approved_vendors: async () => {
      toolInvocations += 1;

      return {
        ok: true,
        count: 0,
        vendors: [],
        note: "Synthetic read-only smoke-test fixture; no live account data was accessed."
      };
    }
  }
});

const result = await agent.run({
  task:
    "Use the list_approved_vendors tool exactly once. " +
    "Then report that the synthetic test directory contains zero approved vendors. " +
    "Do not attempt payment, wallet access or any other operation.",
  runId: `gemini_smoke_${Date.now()}`
});

if (toolInvocations !== 1 || result.toolCallCount !== 1) {
  throw new Error(
    `Gemini did not complete the expected tool call. ` +
    `Invocations=${toolInvocations}; reported=${result.toolCallCount}; ` +
    `status=${result.status}.`
  );
}

if (result.status !== "completed") {
  throw new Error(`Gemini smoke test did not complete: ${result.status}`);
}

console.log("\n========== LIVE GEMINI AGENT SMOKE TEST ==========");
console.log("Model used:", result.modelName || modelName);
console.log("Fallbacks configured:", fallbackModelNames.join(", ") || "none");
console.log("Provider API:", "Google Gemini generateContent");
console.log("Actual model tool calls:", toolInvocations);
console.log("Agent turns:", result.events.filter(
  event => event.type === "agent.completed"
).length + 1);
console.log("Payment tools exposed:", 0);
console.log("Wallet access:", "none");
console.log("\nAgent response:\n" + result.message);
console.log("\nLIVE GEMINI TOOL-CALL TEST PASSED.");
