import { createOpenAICompatible } from "@ai-sdk/openai-compatible";

export function createResumeModel() {
  const apiKey = process.env.MISTRAL_API_KEY;
  if (!apiKey) throw new Error("MISTRAL_API_KEY is not configured");

  const mistral = createOpenAICompatible({
    name: "mistral",
    baseURL: "https://api.mistral.ai/v1",
    apiKey,
    supportsStructuredOutputs: true,
  });

  return mistral(process.env.RESUME_MODEL || "mistral-small-latest");
}
