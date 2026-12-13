import { createOpenAICompatible } from "@ai-sdk/openai-compatible";

export function createMistralProvider() {
  const apiKey = process.env.MISTRAL_API_KEY;
  if (!apiKey) throw new Error("MISTRAL_API_KEY is not configured");

  return createOpenAICompatible({
    name: "mistral",
    baseURL: "https://api.mistral.ai/v1",
    apiKey,
    supportsStructuredOutputs: true,
  });
}
