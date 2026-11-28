import test from "node:test";
import assert from "node:assert/strict";

import {
  AGENT_TOOL_DEFINITIONS,
  createAutonomousAgent
} from "./agent.mjs";

import {
  createOpenAIResponsesModel
} from "./openai.mjs";

import { createGeminiModel } from "./gemini.mjs";

function functionCall(name, args, callId = "call_test_001") {
  return {
    type: "function_call",
    name,
    call_id: callId,
    arguments: JSON.stringify(args)
  };
}

function finalMessage(text) {
  return {
    output: [{
      type: "message",
      role: "assistant",
      content: [{ type: "output_text", text }]
    }]
  };
}

test("agent executes a tool and returns its result to the model", async () => {
  const received = [];
  let turn = 0;

  const model = {
    async createResponse(request) {
      received.push(request);
      turn += 1;

      if (turn === 1) {
        return {
          output: [
            functionCall("search_providers", {
              query: "GPU compute pricing",
              region: "Nigeria and global"
            })
          ]
        };
      }

      return finalMessage("I found two providers and compared their evidence.");
    }
  };

  const agent = createAutonomousAgent({
    model,
    toolHandlers: {
      search_providers: async args => ({
        ok: true,
        results: [
          { name: "Provider A", price: "$2.10/GPU/hr" },
          { name: "Provider B", price: "$2.40/GPU/hr" }
        ],
        query: args.query
      })
    }
  });

  const result = await agent.run({
    task: "Find GPU compute providers and compare hourly prices.",
    runId: "test_run_001"
  });

  assert.equal(result.status, "completed");
  assert.match(result.message, /two providers/);
  assert.equal(result.toolCallCount, 1);
  assert.equal(received.length, 2);

  const replayed = received[1].input;
  assert.ok(replayed.some(item => item.type === "function_call"));

  const toolOutput = replayed.find(
    item => item.type === "function_call_output"
  );

  assert.equal(toolOutput.call_id, "call_test_001");
  assert.match(toolOutput.output, /Provider A/);
});

test("agent requires payment execution to be a standalone model action", async () => {
  let executed = 0;
  let turn = 0;

  const model = {
    async createResponse() {
      turn += 1;

      if (turn === 1) {
        return {
          output: [
            functionCall("execute_payment", {
              preparedPaymentId: "prepared_123"
            }, "call_execute"),
            functionCall("list_approved_vendors", {}, "call_list")
          ]
        };
      }

      return finalMessage("Payment was blocked because execution was combined with another tool call.");
    }
  };

  const agent = createAutonomousAgent({
    model,
    toolHandlers: {
      execute_payment: async () => {
        executed += 1;
        return { ok: true, signature: "should-not-exist" };
      },
      list_approved_vendors: async () => ({ ok: true, vendors: [] })
    }
  });

  const result = await agent.run({
    task: "Find a vendor and execute a payment.",
    runId: "test_run_002"
  });

  assert.equal(executed, 0);
  assert.equal(result.status, "completed");
  assert.equal(result.paymentExecuted, false);
});

test("agent prevents a second successful payment in one run", async () => {
  let turn = 0;
  let executions = 0;

  const model = {
    async createResponse() {
      turn += 1;

      if (turn === 1) {
        return {
          output: [
            functionCall("execute_payment", {
              preparedPaymentId: "prepared_1"
            }, "call_execute_1")
          ]
        };
      }

      if (turn === 2) {
        return {
          output: [
            functionCall("execute_payment", {
              preparedPaymentId: "prepared_2"
            }, "call_execute_2")
          ]
        };
      }

      return finalMessage("One payment was executed. The second was blocked.");
    }
  };

  const agent = createAutonomousAgent({
    model,
    toolHandlers: {
      execute_payment: async () => {
        executions += 1;
        return { ok: true, signature: "confirmed_test_signature" };
      }
    }
  });

  const result = await agent.run({
    task: "Execute a payment within policy.",
    runId: "test_run_003"
  });

  assert.equal(executions, 1);
  assert.equal(result.paymentExecuted, true);
  assert.equal(result.status, "completed");
});

test("agent stops safely at the tool-call limit", async () => {
  let turn = 0;
  let searches = 0;

  const model = {
    async createResponse() {
      turn += 1;

      if (turn === 1) {
        return {
          output: [
            functionCall("search_providers", {
              query: "GPU compute",
              region: "Global"
            }, "call_1"),
            functionCall("search_providers", {
              query: "cloud compute",
              region: "Global"
            }, "call_2")
          ]
        };
      }

      return finalMessage("Search limit reached.");
    }
  };

  const agent = createAutonomousAgent({
    model,
    maxToolCalls: 1,
    toolHandlers: {
      search_providers: async () => {
        searches += 1;
        return { ok: true, results: [] };
      }
    }
  });

  await agent.run({
    task: "Search for cloud providers.",
    runId: "test_run_004"
  });

  assert.equal(searches, 1);
});

test("agent records tool events for audit", async () => {
  const auditEvents = [];

  const model = {
    async createResponse() {
      return finalMessage("No action was necessary.");
    }
  };

  const agent = createAutonomousAgent({
    model,
    toolHandlers: {
      search_providers: async () => ({ ok: true })
    },
    audit: async event => auditEvents.push(event)
  });

  const result = await agent.run({
    task: "Explain the current procurement state.",
    runId: "test_run_005"
  });

  assert.equal(result.status, "completed");
  assert.ok(auditEvents.some(event => event.type === "agent.completed"));
});

test("OpenAI adapter uses Responses API function tools and disables response storage", async () => {
  let captured;

  const model = createOpenAIResponsesModel({
    apiKey: "test_api_key_12345",
    model: "test-model",
    fetchImpl: async (url, options) => {
      captured = { url, options };
      return new Response(JSON.stringify({
        id: "resp_test",
        output: [functionCall("search_providers", {
          query: "GPU compute",
          region: "Global"
        })]
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
  });

  const response = await model.createResponse({
    instructions: "Test instructions",
    input: [{ role: "user", content: "Search." }],
    tools: AGENT_TOOL_DEFINITIONS
  });

  const body = JSON.parse(captured.options.body);

  assert.equal(captured.url, "https://api.openai.com/v1/responses");
  assert.equal(captured.options.method, "POST");
  assert.equal(captured.options.headers.Authorization, "Bearer test_api_key_12345");
  assert.equal(body.store, false);
  assert.equal(body.model, "test-model");
  assert.ok(body.tools.some(tool => tool.name === "execute_payment"));
  assert.equal(response.id, "resp_test");
});

test("OpenAI adapter rejects failed model requests without exposing credentials", async () => {
  const secret = "test_api_key_never_echo";

  const model = createOpenAIResponsesModel({
    apiKey: secret,
    model: "test-model",
    fetchImpl: async () => new Response(JSON.stringify({
      error: { message: "Invalid model for this project." }
    }), {
      status: 400,
      headers: { "Content-Type": "application/json" }
    })
  });

  await assert.rejects(
    model.createResponse({
      instructions: "Test",
      input: "Hello",
      tools: []
    }),
    error => {
      assert.match(error.message, /HTTP 400/);
      assert.equal(error.message.includes(secret), false);
      return true;
    }
  );
});


test("Gemini adapter translates tools and preserves Gemini 3 thought signatures", async () => {
  const requests = [];
  let turn = 0;

  const model = createGeminiModel({
    apiKey: "test_gemini_key_12345",
    model: "gemini-3.8-flash",
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      turn += 1;

      if (turn === 1) {
        return new Response(JSON.stringify({
          responseId: "gemini_response_1",
          candidates: [{
            content: {
              role: "model",
              parts: [{
                functionCall: {
                  id: "gemini_tool_call_1",
                  name: "search_providers",
                  args: {
                    query: "GPU compute",
                    region: "Global"
                  }
                },
                thoughtSignature: "opaque-gemini-signature"
              }]
            }
          }]
        }), {
          status: 200,
          headers: { "Content-Type": "application/json" }
        });
      }

      return new Response(JSON.stringify({
        responseId: "gemini_response_2",
        candidates: [{
          content: {
            role: "model",
            parts: [{ text: "Provider search completed." }]
          }
        }]
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
  });

  const first = await model.createResponse({
    instructions: "You are Quoranta.",
    input: [{ role: "user", content: "Find GPU providers." }],
    tools: AGENT_TOOL_DEFINITIONS
  });

  const firstCall = first.output.find(
    item => item.type === "function_call"
  );
  const rawContent = first.output.find(
    item => item.type === "gemini_raw_content"
  );

  assert.ok(firstCall);
  assert.equal(firstCall.call_id, "gemini_tool_call_1");
  assert.equal(rawContent.content.parts[0].thoughtSignature, "opaque-gemini-signature");

  const toolResult = {
    type: "function_call_output",
    call_id: "gemini_tool_call_1",
    output: JSON.stringify({
      ok: true,
      results: [{ name: "Provider A" }]
    })
  };

  const second = await model.createResponse({
    instructions: "You are Quoranta.",
    input: [
      { role: "user", content: "Find GPU providers." },
      ...first.output,
      toolResult
    ],
    tools: AGENT_TOOL_DEFINITIONS
  });

  const firstRequest = JSON.parse(requests[0].options.body);
  const secondRequest = JSON.parse(requests[1].options.body);

  assert.match(requests[0].url, /gemini-3\.8-flash:generateContent$/);
  assert.equal(requests[0].options.headers["x-goog-api-key"], "test_gemini_key_12345");
  assert.equal(firstRequest.tools[0].functionDeclarations.length, AGENT_TOOL_DEFINITIONS.length);

  const searchTool = firstRequest.tools[0].functionDeclarations.find(
    tool => tool.name === "search_providers"
  );

  assert.equal(searchTool.parameters.type, "OBJECT");
  assert.deepEqual(searchTool.parameters.required, ["query", "region"]);
  assert.equal("additionalProperties" in searchTool.parameters, false);

  const replayedModelContent = secondRequest.contents.find(
    content =>
      content.role === "model" &&
      content.parts.some(part => part.functionCall)
  );

  const replayedCall = replayedModelContent.parts.find(
    part => part.functionCall
  );

  assert.equal(
    replayedCall.thoughtSignature,
    "opaque-gemini-signature"
  );
  assert.deepEqual(
    replayedModelContent.parts,
    rawContent.content.parts
  );

  const replayedResult = secondRequest.contents
    .flatMap(content => content.parts)
    .find(part => part.functionResponse);

  assert.equal(replayedResult.functionResponse.name, "search_providers");
  assert.equal(replayedResult.functionResponse.id, "gemini_tool_call_1");
  assert.equal(
    replayedResult.functionResponse.response.result.results[0].name,
    "Provider A"
  );

  const secondMessage = second.output.find(
    item => item.type === "message"
  );

  assert.ok(secondMessage, "Gemini response should contain a model message.");
  assert.equal(
    secondMessage.content[0].text,
    "Provider search completed."
  );
});

test("Gemini adapter rejects unmatched tool results instead of guessing function names", async () => {
  const model = createGeminiModel({
    apiKey: "test_gemini_key_12345",
    fetchImpl: async () => {
      throw new Error("Fetch should not be called.");
    }
  });

  await assert.rejects(
    model.createResponse({
      instructions: "Test",
      input: [{
        type: "function_call_output",
        call_id: "missing_call",
        output: "{}"
      }],
      tools: AGENT_TOOL_DEFINITIONS
    }),
    /no matching call/
  );
});

test("Gemini adapter handles provider errors without exposing the API key", async () => {
  const secret = "test_gemini_secret_not_to_leak";

  const model = createGeminiModel({
    apiKey: secret,
    fetchImpl: async () => new Response(JSON.stringify({
      error: { message: "Model quota exhausted." }
    }), {
      status: 429,
      headers: { "Content-Type": "application/json" }
    })
  });

  await assert.rejects(
    model.createResponse({
      instructions: "Test",
      input: [{ role: "user", content: "Hello." }],
      tools: AGENT_TOOL_DEFINITIONS
    }),
    error => {
      assert.match(error.message, /HTTP 429/);
      assert.equal(error.message.includes(secret), false);
      return true;
    }
  );
});


test("Gemini adapter does not invent a native call ID when none was returned", async () => {
  const requests = [];

  const model = createGeminiModel({
    apiKey: "test_gemini_key_12345",
    model: "gemini-3.8-flash",
    fetchImpl: async (url, options) => {
      requests.push(JSON.parse(options.body));

      if (requests.length === 1) {
        return new Response(JSON.stringify({
          candidates: [{
            content: {
              role: "model",
              parts: [{
                functionCall: {
                  name: "list_approved_vendors",
                  args: {}
                }
              }]
            }
          }]
        }), {
          status: 200,
          headers: { "Content-Type": "application/json" }
        });
      }

      return new Response(JSON.stringify({
        candidates: [{
          content: {
            role: "model",
            parts: [{ text: "No approved vendors were returned." }]
          }
        }]
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
  });

  const first = await model.createResponse({
    instructions: "Test.",
    input: [{ role: "user", content: "List approved vendors." }],
    tools: AGENT_TOOL_DEFINITIONS
  });

  const call = first.output.find(item => item.type === "function_call");
  assert.ok(call);
  assert.match(call.call_id, /^gemini_call_/);

  await model.createResponse({
    instructions: "Test.",
    input: [
      { role: "user", content: "List approved vendors." },
      ...first.output,
      {
        type: "function_call_output",
        call_id: call.call_id,
        output: JSON.stringify({ ok: true, vendors: [] })
      }
    ],
    tools: AGENT_TOOL_DEFINITIONS
  });

  const functionResponse = requests[1].contents
    .flatMap(content => content.parts)
    .find(part => part.functionResponse)?.functionResponse;

  assert.ok(functionResponse);
  assert.equal(functionResponse.name, "list_approved_vendors");
  assert.equal("id" in functionResponse, false);
});


test("Gemini adapter fails over on transient errors and pins the fallback for a run", async () => {
  const requestedModels = [];

  const model = createGeminiModel({
    apiKey: "test_gemini_key_12345",
    model: "quoranta-primary",
    fallbackModels: ["quoranta-fallback"],
    fetchImpl: async url => {
      const requestedModel = url.match(/\/models\/([^:]+):generateContent$/)?.[1];
      requestedModels.push(requestedModel);

      if (requestedModel === "quoranta-primary") {
        return new Response(JSON.stringify({
          error: { message: "Temporary model overload." }
        }), {
          status: 503,
          headers: { "Content-Type": "application/json" }
        });
      }

      return new Response(JSON.stringify({
        candidates: [{
          content: {
            role: "model",
            parts: [{ text: "Fallback model is ready." }]
          }
        }]
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
  });

  const runModel = model.createRunModel();
  const request = {
    instructions: "Test model failover.",
    input: [{ role: "user", content: "Respond with readiness." }],
    tools: []
  };

  const first = await runModel.createResponse(request);
  const second = await runModel.createResponse(request);

  assert.equal(runModel.getModelName(), "quoranta-fallback");
  assert.deepEqual(requestedModels, [
    "quoranta-primary",
    "quoranta-fallback",
    "quoranta-fallback"
  ]);
  assert.ok(first.output.some(item => item.type === "message"));
  assert.ok(second.output.some(item => item.type === "message"));
});

test("Gemini adapter does not switch models after a run has selected its primary", async () => {
  const requestedModels = [];
  let primaryAttempts = 0;

  const model = createGeminiModel({
    apiKey: "test_gemini_key_12345",
    model: "quoranta-primary",
    fallbackModels: ["quoranta-fallback"],
    fetchImpl: async url => {
      const requestedModel = url.match(/\/models\/([^:]+):generateContent$/)?.[1];
      requestedModels.push(requestedModel);

      if (requestedModel === "quoranta-primary") {
        primaryAttempts += 1;

        if (primaryAttempts > 1) {
          return new Response(JSON.stringify({
            error: { message: "Temporary model overload." }
          }), {
            status: 503,
            headers: { "Content-Type": "application/json" }
          });
        }
      }

      return new Response(JSON.stringify({
        candidates: [{
          content: {
            role: "model",
            parts: [{ text: "Primary model is ready." }]
          }
        }]
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
  });

  const runModel = model.createRunModel();
  const request = {
    instructions: "Test model pinning.",
    input: [{ role: "user", content: "Respond with readiness." }],
    tools: []
  };

  await runModel.createResponse(request);
  assert.equal(runModel.getModelName(), "quoranta-primary");

  await assert.rejects(
    runModel.createResponse(request),
    /Gemini API failed with HTTP 503/
  );

  assert.deepEqual(requestedModels, [
    "quoranta-primary",
    "quoranta-primary"
  ]);
  assert.equal(runModel.getModelName(), "quoranta-primary");
});


test("agent repeats actions when independent goal verification is incomplete", async () => {
  let modelTurns = 0;
  let verificationCalls = 0;
  const auditEvents = [];

  const model = {
    async createResponse({ input }) {
      modelTurns += 1;

      if (modelTurns === 1) {
        return {
          output: [{
            type: "message",
            role: "assistant",
            content: [{
              type: "output_text",
              text: "The task is complete."
            }]
          }]
        };
      }

      if (modelTurns === 2) {
        assert.match(
          input.at(-1).content,
          /INDEPENDENT GOAL VERIFICATION: NOT COMPLETE/
        );

        return {
          output: [{
            type: "function_call",
            name: "list_approved_vendors",
            call_id: "goal_check_call_1",
            arguments: "{}"
          }]
        };
      }

      return {
        output: [{
          type: "message",
          role: "assistant",
          content: [{
            type: "output_text",
            text: "The vendor directory has now been checked."
          }]
        }]
      };
    }
  };

  const agent = createAutonomousAgent({
    model,
    toolHandlers: {
      list_approved_vendors: async () => ({
        ok: true,
        count: 0,
        vendors: []
      })
    },
    audit: async event => auditEvents.push(event),
    maxTurns: 4,
    maxToolCalls: 4,
    verifyCompletion: async ({ toolResults }) => {
      verificationCalls += 1;

      const inspected = toolResults.some(
        item =>
          item.tool === "list_approved_vendors" &&
          item.result?.ok === true
      );

      return inspected
        ? {
            complete: true,
            evidence: "The owner-approved vendor directory was inspected."
          }
        : {
            complete: false,
            reason: "The owner-approved vendor directory must be inspected."
          };
    }
  });

  const result = await agent.run({
    task: "Inspect the approved vendor directory.",
    runId: "goal_verify_test_01"
  });

  assert.equal(result.status, "completed");
  assert.equal(result.toolCallCount, 1);
  assert.equal(modelTurns, 3);
  assert.equal(verificationCalls, 2);

  assert.ok(auditEvents.some(
    event => event.type === "agent.goal_check" && event.complete === false
  ));
  assert.ok(auditEvents.some(
    event => event.type === "agent.goal_check" && event.complete === true
  ));
});

test("agent does not claim completion when independent goal verification never passes", async () => {
  let modelTurns = 0;
  const auditEvents = [];

  const model = {
    async createResponse() {
      modelTurns += 1;

      return {
        output: [{
          type: "message",
          role: "assistant",
          content: [{
            type: "output_text",
            text: "Everything is complete."
          }]
        }]
      };
    }
  };

  const agent = createAutonomousAgent({
    model,
    toolHandlers: {
      list_approved_vendors: async () => ({
        ok: true,
        count: 0,
        vendors: []
      })
    },
    audit: async event => auditEvents.push(event),
    maxTurns: 2,
    maxToolCalls: 2,
    verifyCompletion: async () => ({
      complete: false,
      reason: "No independent evidence was recorded."
    })
  });

  const result = await agent.run({
    task: "Verify that the required work is complete.",
    runId: "goal_verify_limit_01"
  });

  assert.equal(modelTurns, 2);
  assert.equal(result.status, "needs_attention");
  assert.equal(result.toolCallCount, 0);
  assert.equal(
    auditEvents.some(event => event.type === "agent.completed"),
    false
  );
  assert.ok(
    auditEvents.some(event => event.type === "agent.limit_reached")
  );
});


test("agent appends task-specific instructions without replacing core rules", async () => {
  let observedInstructions = "";

  const model = {
    async createResponse({ instructions }) {
      observedInstructions = instructions;

      return {
        output: [{
          type: "message",
          role: "assistant",
          content: [{
            type: "output_text",
            text: "Read-only task completed."
          }]
        }]
      };
    }
  };

  const agent = createAutonomousAgent({
    model,
    toolHandlers: {
      list_approved_vendors: async () => ({
        ok: true,
        count: 0,
        vendors: []
      })
    },
    additionalInstructions:
      "READ-ONLY TEST CONSTRAINT: Never prepare or execute a payment."
  });

  const result = await agent.run({
    task: "Inspect the approved vendor directory.",
    runId: "additional_instructions_test"
  });

  assert.equal(result.status, "completed");
  assert.match(observedInstructions, /autonomous procurement and payment agent/i);
  assert.match(observedInstructions, /READ-ONLY TEST CONSTRAINT/);
});
