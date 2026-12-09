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
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${config.gemini.model}:generateContent`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": config.gemini.apiKey },
    body: JSON.stringify({
      contents: [
        {
          parts: [{ text: MENU_PROMPT }, { inline_data: { mime_type: mimeType, data: image.toString("base64") } }],
        },
      ],
      generationConfig: { responseMimeType: "application/json", temperature: 0.1 },
    }),
  });
  if (!res.ok) throw new Error(`Gemini error ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data: any = await res.json();
  const text: string = data?.candidates?.[0]?.content?.parts?.map((p: any) => p.text ?? "").join("") ?? "";
  return parseMenuDraft(text);
}
