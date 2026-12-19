import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";

/**
 * One place that talks to an AI model and returns JSON checked against a zod schema.
 *
 * - ANTHROPIC_API_KEY set: Claude (paid).
 * - else GEMINI_API_KEY set: Google Gemini (has a free tier, no card needed).
 * - neither: aiProvider() is null and callers use their no-AI fallback.
 */
export type Provider = "claude" | "gemini";

export function aiProvider(): Provider | null {
  if (process.env.ANTHROPIC_API_KEY?.trim()) return "claude";
  if (process.env.GEMINI_API_KEY?.trim()) return "gemini";
  return null;
}

export async function generateJson<T>(opts: {
  schema: z.ZodType<T>;
  system: string;
  user: string;
  maxTokens?: number;
}): Promise<T> {
  const provider = aiProvider();
  if (provider === "claude") return claudeJson(opts);
  if (provider === "gemini") return geminiJson(opts);
  throw new Error("No AI provider configured");
}

// ---------- Claude ----------

const CLAUDE_MODEL = "claude-opus-5-5";
let _claude: Anthropic | null = null;

async function claudeJson<T>({ schema, system, user, maxTokens = 16000 }: { schema: z.ZodType<T>; system: string; user: string; maxTokens?: number }): Promise<T> {
  _claude ??= new Anthropic();
  const response = await _claude.messages.parse({
    model: CLAUDE_MODEL,
    max_tokens: maxTokens,
    output_config: { effort: "low", format: zodOutputFormat(schema as z.ZodType<T> & z.ZodObject) },
    system,
    messages: [{ role: "user", content: user }],
  });
  if (response.stop_reason === "refusal" || !response.parsed_output) throw new Error("Claude returned no result");
  return response.parsed_output as T;
}

// ---------- Gemini ----------

// gemini-3.8-flash is on Google's free tier (Dec 2026). Override with GEMINI_MODEL if Google renames it.
const GEMINI_MODELS = () =>
  [...new Set([process.env.GEMINI_MODEL?.trim() || "gemini-3.8-flash", "gemini-flash-latest"])];

type GeminiResponse = {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  error?: { message?: string };
};

function jsonSchemaFor(schema: z.ZodType) {
  const s = z.toJSONSchema(schema) as Record<string, unknown>;
  delete s.$schema;
  return s;
}

function parseJsonText(text: string): unknown {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  return JSON.parse(cleaned);
}

async function geminiJson<T>({ schema, system, user, maxTokens = 8192 }: { schema: z.ZodType<T>; system: string; user: string; maxTokens?: number }): Promise<T> {
  const key = process.env.GEMINI_API_KEY!.trim();
  const jsonSchema = jsonSchemaFor(schema);

  const call = async (model: string, withSchema: boolean) => {
    const generationConfig: Record<string, unknown> = { responseMimeType: "application/json", maxOutputTokens: maxTokens };
    if (withSchema) generationConfig.responseJsonSchema = jsonSchema;
    const systemText = withSchema
      ? system
      : `${system}\n\nReply with only JSON that matches this JSON Schema:\n${JSON.stringify(jsonSchema)}`;
    return fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemText }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(45_000),
    });
  };

  let lastError = "Gemini request failed";
  for (const model of GEMINI_MODELS()) {
    let res = await call(model, true);
    // Older/newer API versions may not accept the schema field: retry with the schema in the prompt.
    if (res.status === 400) res = await call(model, false);
    if (res.status === 404) {
      lastError = `Gemini model ${model} not found`;
      continue;
    }
    const data = (await res.json().catch(() => ({}))) as GeminiResponse;
    if (!res.ok) {
      if (res.status === 429) throw new Error("Gemini free-tier limit reached. Try again in a minute.");
      throw new Error(`Gemini error ${res.status}: ${data.error?.message ?? ""}`.trim());
    }
    const text = (data.candidates?.[0]?.content?.parts ?? [])
      .filter((p) => !p.thought && p.text)
      .map((p) => p.text)
      .join("");
    if (!text) throw new Error("Gemini returned no text");
    return schema.parse(parseJsonText(text));
  }
  throw new Error(lastError);
}
