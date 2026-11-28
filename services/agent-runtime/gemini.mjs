function toGeminiSchema(schema) {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) {
    return schema;
  }

  const result = {};

  for (const [key, value] of Object.entries(schema)) {
    if (
      key === "additionalProperties" ||
      key === "pattern" ||
      key === "strict"
    ) {
      continue;
    }

    if (key === "type" && typeof value === "string") {
      result.type = value.toUpperCase();
    } else if (key === "properties" && value && typeof value === "object") {
      result.properties = Object.fromEntries(
        Object.entries(value).map(([name, property]) => [
          name,
          toGeminiSchema(property)
        ])
      );
    } else if (key === "items") {
      result.items = toGeminiSchema(value);
    } else if (key === "required" || key === "enum") {
      result[key] = value;
    } else if (
      key === "description" ||
      key === "format" ||
      key === "nullable"
    ) {
      result[key] = value;
    }
  }

  return result;
}

function parseToolOutput(output) {
  try {
    return JSON.parse(output);
  } catch {
    return { text: String(output ?? "") };
  }
}

function toGeminiContents(input, callNames) {
  const contents = [];

  function append(role, part) {
    const previous = contents.at(-1);

    if (previous?.role === role) {
      previous.parts.push(part);
    } else {
      contents.push({ role, parts: [part] });
    }
  }

  for (const item of input) {
    if (item?.role === "user" && typeof item.content === "string") {
      append("user", { text: item.content });
      continue;
    }

    // Replay Gemini's original Content object without reconstructing it.
    // This preserves opaque signatures and all metadata on every Part.
    if (
      item?.type === "gemini_raw_content" &&
      item.content &&
      Array.isArray(item.content.parts)
    ) {
      contents.push(item.content);
      continue;
    }

    // The normalised call is used by Quoranta's provider-neutral
    // orchestrator. The original Gemini call is already in raw content.
    if (item?.type === "function_call") {
      continue;
    }

    if (item?.type === "function_call_output") {
      const call = callNames.get(item.call_id);

      if (!call) {
        throw new Error(
          `Gemini function response has no matching call: ${item.call_id}`
        );
      }

      const functionResponse = {
        name: call.name,
        response: {
          result: parseToolOutput(item.output)
        }
      };

      // Only echo a native Gemini call ID when Gemini actually supplied one.
      if (call.nativeId) {
        functionResponse.id = call.nativeId;
      }

      append("user", { functionResponse });
    }
  }

  return contents;
}

function createGeminiSingleModel({
  apiKey,
  model = "gemini-3.5-flash-lite",
  fetchImpl = globalThis.fetch,
  endpoint = "https://generativelanguage.googleapis.com/v1beta",
  maxOutputTokens = 2_000,
  temperature = 0.2
}) {
  if (typeof apiKey !== "string" || apiKey.length < 10) {
    throw new Error("GEMINI_API_KEY is required.");
  }

  if (!/^[A-Za-z0-9._-]+$/.test(model)) {
    throw new Error("Invalid Gemini model identifier.");
  }

  if (typeof fetchImpl !== "function") {
    throw new Error("A fetch implementation is required.");
  }

  const callNames = new Map();
  let callCounter = 0;

  return {
    async createResponse({ instructions, input, tools }) {
      const functionDeclarations = tools.map(tool => ({
        name: tool.name,
        description: tool.description,
        parameters: toGeminiSchema(tool.parameters)
      }));

      const requestBody = {
        systemInstruction: {
          parts: [{ text: instructions }]
        },
        contents: toGeminiContents(input, callNames),
        tools: [{ functionDeclarations }],
        toolConfig: {
          functionCallingConfig: {
            mode: "AUTO"
          }
        },
        generationConfig: {
          temperature,
          maxOutputTokens
        }
      };

      const url =
        `${endpoint.replace(/\/+$/, "")}/models/` +
        `${encodeURIComponent(model)}:generateContent`;

      const response = await fetchImpl(url, {
        method: "POST",
        headers: {
          "x-goog-api-key": apiKey,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(requestBody),
        signal: AbortSignal.timeout(90_000)
      });

      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        const message = typeof payload?.error?.message === "string"
          ? payload.error.message.slice(0, 500)
          : "Gemini rejected the request.";

        const apiError = new Error(
          `Gemini API failed with HTTP ${response.status}: ${message}`
        );
        apiError.status = response.status;
        throw apiError;
      }

      const candidateContent = payload?.candidates?.[0]?.content;
      const parts = candidateContent?.parts;

      if (!candidateContent || !Array.isArray(parts)) {
        throw new Error(
          "Gemini returned no candidate content. Check model availability, safety and quota."
        );
      }

      const output = [{
        type: "gemini_raw_content",
        content: candidateContent
      }];

      for (const part of parts) {
        if (part?.functionCall?.name) {
          const call = part.functionCall;
          const nativeId =
            typeof call.id === "string" && call.id.length > 0
              ? call.id
              : null;

          const callId = nativeId ?? `gemini_call_${++callCounter}`;

          callNames.set(callId, {
            name: call.name,
            nativeId
          });

          output.push({
            type: "function_call",
            name: call.name,
            arguments: JSON.stringify(call.args ?? {}),
            call_id: callId
          });
        }

        if (typeof part?.text === "string" && part.text.trim()) {
          output.push({
            type: "message",
            role: "assistant",
            content: [{
              type: "output_text",
              text: part.text
            }]
          });
        }
      }

      if (
        !parts.some(part => part?.functionCall?.name) &&
        !parts.some(part => typeof part?.text === "string" && part.text.trim())
      ) {
        throw new Error(
          "Gemini returned neither text nor a function call."
        );
      }

      return {
        id: payload.responseId || payload.response_id || null,
        output
      };
    }
  };
}


const GEMINI_TRANSIENT_HTTP_STATUSES = new Set([
  408, 429, 500, 502, 503, 504
]);

export function createGeminiModel({
  apiKey,
  model = "gemini-3.5-flash-lite",
  fallbackModels = ["gemini-3.1-flash-lite"],
  fetchImpl = globalThis.fetch,
  endpoint = "https://generativelanguage.googleapis.com/v1beta",
  maxOutputTokens = 2_000,
  temperature = 0.2
}) {
  if (!Array.isArray(fallbackModels)) {
    throw new Error("GEMINI_FALLBACK_MODELS must be an array.");
  }

  const modelNames = [model, ...fallbackModels];

  if (
    modelNames.some(
      name => typeof name !== "string" || !/^[A-Za-z0-9._-]+$/.test(name)
    )
  ) {
    throw new Error("Invalid Gemini model identifier in model priority list.");
  }

  if (new Set(modelNames).size !== modelNames.length) {
    throw new Error("Gemini primary and fallback model identifiers must be unique.");
  }

  function createRunModel() {
    // Each client has its own call-ID map and preserves its own raw
    // Gemini Content objects and thought signatures.
    const clients = modelNames.map(modelName =>
      createGeminiSingleModel({
        apiKey,
        model: modelName,
        fetchImpl,
        endpoint,
        maxOutputTokens,
        temperature
      })
    );

    let selectedIndex = null;

    return {
      getModelName() {
        return modelNames[selectedIndex ?? 0];
      },

      async createResponse(request) {
        // A successful response pins this model for the rest of the run.
        if (selectedIndex !== null) {
          return clients[selectedIndex].createResponse(request);
        }

        for (let index = 0; index < clients.length; index += 1) {
          try {
            const result = await clients[index].createResponse(request);
            selectedIndex = index;
            return result;
          } catch (error) {
            const retryable = GEMINI_TRANSIENT_HTTP_STATUSES.has(error?.status);
            const anotherModelExists = index < clients.length - 1;

            if (!retryable || !anotherModelExists) {
              throw error;
            }
          }
        }

        throw new Error("No configured Gemini model could complete the request.");
      }
    };
  }

  // Maintain compatibility with direct adapter callers and tests.
  const defaultRunModel = createRunModel();

  return {
    createRunModel,

    createResponse(request) {
      return defaultRunModel.createResponse(request);
    },

    getModelName() {
      return defaultRunModel.getModelName();
    }
  };
}
