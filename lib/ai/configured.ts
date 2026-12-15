import type { AiProvider } from "./provider";

const keyByProvider: Record<AiProvider, string> = {
  xai: "XAI_API_KEY",
  openai: "OPENAI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  google: "GOOGLE_GENERATIVE_AI_API_KEY",
  gateway: "AI_GATEWAY_API_KEY",
};

export function hasAIProvider(env: Record<string, string | undefined> = process.env) {
  const selected = env.AI_PROVIDER || "xai";
  const provider = selected === "gateway" && env.XAI_API_KEY?.trim() ? "xai" : selected;
  return Object.hasOwn(keyByProvider, provider) && !!env[keyByProvider[provider as AiProvider]]?.trim();
}
