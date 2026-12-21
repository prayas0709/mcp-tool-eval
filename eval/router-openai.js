// Adapter for any OpenAI-compatible chat-completions endpoint with tool calling.
// Point it at OpenAI, Anthropic's compatibility endpoint, vLLM, Ollama or a local stub:
//   BASE_URL=http://localhost:11434/v1 MODEL=llama3 API_KEY=... node eval/run.js --router openai
// It is deliberately thin: the harness measures whatever model you give it.

export function jsonSchemaFor(inputSchema, z) {
  return z.toJSONSchema(z.object(inputSchema), { io: "input" });
}

export function openAiRouter({ baseUrl, apiKey, model, z, temperature = 0, timeoutMs = 60000 }) {
  return async function routeWithModel(request, tools) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(`${baseUrl.replace(/\/+$/, "")}/chat/completions`, {
        method: "POST",
        signal: ctrl.signal,
        headers: {
          "content-type": "application/json",
          ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({
          model,
          temperature,
          tool_choice: "auto",
          messages: [
            {
              role: "system",
              content:
                "You are a tool router. Call exactly one tool when it can answer the request. " +
                "If no tool fits, or a required argument is missing, do not call a tool.",
            },
            { role: "user", content: request },
          ],
          tools: tools.map((t) => ({
            type: "function",
            function: {
              name: t.name,
              description: t.description,
              parameters: jsonSchemaFor(t.inputSchema, z),
            },
          })),
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} from model endpoint`);
      const json = await res.json();
      const call = json?.choices?.[0]?.message?.tool_calls?.[0];
      if (!call) return { tool: null, args: {}, reason: "no_tool_call" };
      let args = {};
      try {
        args = JSON.parse(call.function?.arguments || "{}");
      } catch {
        args = {};
      }
      return { tool: call.function?.name ?? null, args, reason: "model" };
    } finally {
      clearTimeout(timer);
    }
  };
}
