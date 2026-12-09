import { config, whatsappEnabled } from "../config.js";

/**
 * Minimal WhatsApp Cloud API client (official Meta API).
 * If WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID are not set, messages are only
 * printed to the console ("dry run") so you can develop without WhatsApp.
 */
type Payload = Record<string, unknown>;

export const sentLog: { to: string; payload: Payload }[] = []; // handy for tests / debugging

async function send(to: string, payload: Payload): Promise<boolean> {
  const body = { messaging_product: "whatsapp", recipient_type: "individual", to, ...payload };
  sentLog.push({ to, payload });
  if (sentLog.length > 200) sentLog.shift();

  if (!whatsappEnabled()) {
    console.log(`[whatsapp dry-run] -> ${to}:`, JSON.stringify(payload));
    return true;
  }
  const url = `https://graph.facebook.com/${config.whatsapp.graphVersion}/${config.whatsapp.phoneNumberId}/messages`;
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${config.whatsapp.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (res.ok) {
    const data = (await res.json().catch(() => ({}))) as { messages?: { id: string }[] };
    console.log(`[whatsapp] sent ${String(payload.type)} to ${mask(to)} (id ${data.messages?.[0]?.id ?? "?"})`);
    return true;
  } else {
    // Common causes: expired temporary token, recipient not added as a test number,
    // or the 24-hour customer service window has closed (needs a template message).
    console.error(`[whatsapp] send failed ${res.status}:`, await res.text());
    return false;
  }
}

/** Template variables may not contain new lines, tabs or 4+ spaces in a row. */
const clean = (v: string) => String(v).replace(/[\n\t]+/g, " ").replace(/ {4,}/g, "   ").trim().slice(0, 900) || "-";

export const wa = {
  /** Approved template message: works outside the 24-hour window (Meta may charge per conversation). */
  template: (to: string, name: string, params: string[], opts: { otpCode?: string; lang?: string } = {}) => {
    const components: unknown[] = [];
    if (params.length) components.push({ type: "body", parameters: params.map((p) => ({ type: "text", text: clean(p) })) });
    if (opts.otpCode) components.push({ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: opts.otpCode }] });
    return send(to, { type: "template", template: { name, language: { code: opts.lang ?? "en" }, components } });
  },

  text: (to: string, text: string) => send(to, { type: "text", text: { preview_url: true, body: text } }),

  /** Up to 3 quick-reply buttons (WhatsApp limit). Titles max 20 characters. */
  buttons: (to: string, text: string, buttons: { id: string; title: string }[]) =>
    send(to, {
      type: "interactive",
      interactive: {
        type: "button",
        body: { text },
        action: {
          buttons: buttons.slice(0, 3).map((b) => ({ type: "reply", reply: { id: b.id, title: b.title.slice(0, 20) } })),
        },
      },
    }),

  /** A message with a single "open link" button, used for the web store. */
  link: (to: string, text: string, buttonText: string, url: string) =>
    send(to, {
      type: "interactive",
      interactive: {
        type: "cta_url",
        body: { text },
        action: { name: "cta_url", parameters: { display_text: buttonText.slice(0, 20), url } },
      },
    }),
};

/** Pulls the useful parts out of a WhatsApp webhook payload. */
export interface IncomingMessage {
  id?: string; // WhatsApp message id (wamid…), used to ignore repeats
  from: string;
  name?: string;
  text?: string; // typed text
  buttonId?: string; // id of a tapped quick-reply button
  location?: { lat: number; lng: number; address?: string };
}

export function extractMessages(body: any): IncomingMessage[] {
  const out: IncomingMessage[] = [];
  for (const entry of body?.entry ?? []) {
    for (const change of entry?.changes ?? []) {
      const value = change?.value;
      const contacts = value?.contacts ?? [];
      for (const m of value?.messages ?? []) {
        const name = contacts.find((c: any) => c.wa_id === m.from)?.profile?.name;
        const id: string | undefined = m.id;
        if (m.type === "text") out.push({ id, from: m.from, name, text: m.text?.body ?? "" });
        else if (m.type === "interactive")
          out.push({ id, from: m.from, name, buttonId: m.interactive?.button_reply?.id ?? m.interactive?.list_reply?.id });
        else if (m.type === "button") out.push({ id, from: m.from, name, text: m.button?.text ?? "" });
        else if (m.type === "location" && typeof m.location?.latitude === "number")
          out.push({ id, from: m.from, name, location: { lat: m.location.latitude, lng: m.location.longitude, address: m.location.address ?? m.location.name } });
      }
    }
  }
  return out;
}

/** Show only the last 4 digits of a phone number in logs. */
export const mask = (phone: string) => `…${phone.slice(-4)}`;

/** Delivery problems arrive later as "statuses" webhooks (e.g. 131030 = number not in the test allow-list). */
export function logStatuses(body: any) {
  for (const entry of body?.entry ?? []) {
    for (const change of entry?.changes ?? []) {
      for (const st of change?.value?.statuses ?? []) {
        const errs = (st.errors ?? []).map((e: any) => `${e.code} ${e.title}${e.error_data?.details ? ` – ${e.error_data.details}` : ""}`);
        console.log(`[whatsapp] status ${st.status} for ${mask(String(st.recipient_id ?? ""))}${errs.length ? ` ERROR: ${errs.join("; ")}` : ""}`);
      }
    }
  }
}
