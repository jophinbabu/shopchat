import { config } from "../config.js";
import { MENU_PROMPT, parseMenuDraft, type DraftItem } from "./menuParse.js";

/**
 * Sends a menu photo to Google Gemini (free tier available) and returns a draft item list.
 * Get a free key at https://aistudio.google.com/apikey and put it in GEMINI_API_KEY.
 */
export async function readMenuPhoto(image: Buffer, mimeType: string): Promise<DraftItem[]> {
  if (!config.gemini.apiKey) {
    throw new Error("GEMINI_API_KEY is not set in server/.env – add a free key from aistudio.google.com/apikey");
  }
  const body = JSON.stringify({
    contents: [
      {
        parts: [{ text: MENU_PROMPT }, { inline_data: { mime_type: mimeType, data: image.toString("base64") } }],
      },
    ],
    generationConfig: { responseMimeType: "application/json", temperature: 0.1 },
  });
  // Google retires model names from time to time. Try the configured one, then current fallbacks.
  const models = [...new Set([config.gemini.model, ...FALLBACK_MODELS])];
  let lastError = "";
  for (const model of models) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": config.gemini.apiKey },
      body,
    });
    if (res.ok) {
      if (model !== config.gemini.model) console.warn(`[gemini] "${config.gemini.model}" unavailable – used "${model}". Update GEMINI_MODEL.`);
      const data: any = await res.json();
      const text: string = data?.candidates?.[0]?.content?.parts?.map((p: any) => p.text ?? "").join("") ?? "";
      return parseMenuDraft(text);
    }
    lastError = `Gemini error ${res.status}: ${(await res.text()).slice(0, 300)}`;
    // only move on to the next model when this one is missing/retired; other errors (bad key, quota) are real
    if (res.status !== 404) break;
  }
  if (/API key|PERMISSION_DENIED|403/.test(lastError)) throw new Error("The Gemini API key is not valid. Check GEMINI_API_KEY in Render settings.");
  if (/429|quota|RESOURCE_EXHAUSTED/i.test(lastError)) throw new Error("The free AI limit is used up for now. Please try again in a few minutes.");
  console.error(lastError);
  throw new Error("Couldn't read the menu photo right now. Please try again, or add the items by hand.");
}

/** Newest first. Override with GEMINI_MODEL if Google renames them again. */
const FALLBACK_MODELS = ["gemini-3.5-flash-lite", "gemini-flash-latest", "gemini-flash-lite-latest"];
