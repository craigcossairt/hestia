import assert from "node:assert/strict";
import test from "node:test";
import { hasAIProvider } from "./configured";

test("only a configured model provider enables optional AI features", () => {
  assert.equal(hasAIProvider({}), false);
  assert.equal(hasAIProvider({ XAI_API_KEY: "sample" }), true);
  assert.equal(hasAIProvider({ AI_PROVIDER: "openai", XAI_API_KEY: "sample" }), false);
  assert.equal(hasAIProvider({ AI_PROVIDER: "google", GOOGLE_GENERATIVE_AI_API_KEY: " " }), false);
  assert.equal(hasAIProvider({ AI_PROVIDER: "gateway", AI_GATEWAY_API_KEY: "sample" }), true);
  assert.equal(hasAIProvider({ AI_PROVIDER: "unknown", XAI_API_KEY: "sample" }), false);
});
