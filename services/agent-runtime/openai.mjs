export function createOpenAIResponsesModel({
  apiKey,
  model,
  fetchImpl = globalThis.fetch,
  endpoint = "https://api.openai.com/v1/responses",
  maxOutputTokens = 2_000
}) {
  if (typeof apiKey !== "string" || apiKey.length < 10) {
    throw new Error("OPENAI_API_KEY is required.");
  }

  if (typeof model !== "string" || !model.trim()) {
    throw new Error("OPENAI_MODEL is required.");
  }

  if (typeof fetchImpl !== "function") {
    throw new Error("A fetch implementation is required.");
  }

  return {
    async createResponse({ instructions, input, tools }) {
      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model,
          instructions,
          input,
          tools,
          store: false,
          max_output_tokens: maxOutputTokens
        }),
        signal: AbortSignal.timeout(90_000)
      });

      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        const message =
          typeof payload?.error?.message === "string"
            ? payload.error.message.slice(0, 500)
            : "The model provider rejected the request.";

        throw new Error(
          `OpenAI Responses API failed with HTTP ${response.status}: ${message}`
        );
      }

      if (!Array.isArray(payload?.output)) {
        throw new Error("OpenAI returned a response without an output array.");
      }

      return payload;
    }
  };
}
