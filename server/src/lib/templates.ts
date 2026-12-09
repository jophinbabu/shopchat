import { config } from "../config.js";

/**
 * WhatsApp message templates ShopChat needs. WhatsApp only allows free-form messages within
 * 24 hours of the customer's last message; everything else must use a Meta-approved template.
 * The dashboard's "Set up WhatsApp templates" button submits these to Meta for approval.
 */
export const TEMPLATES = {
  orderReceived: "shopchat_order_received",
  orderUpdate: "shopchat_order_update",
  newOrder: "shopchat_new_order",
  dailySummary: "shopchat_daily_summary",
  loginCode: "shopchat_login_code",
} as const;

const utility = (name: string, text: string, example: string[]) => ({
  name,
  language: "en",
  category: "UTILITY",
  components: [{ type: "BODY", text, example: { body_text: [example] } }],
});

export const TEMPLATE_DEFINITIONS = [
  utility(
    TEMPLATES.orderReceived,
    "Hi {{1}}, your order #{{2}} at {{3}} has been received. Total: {{4}}. You can track it here: {{5}} Thank you for ordering!",
    ["Anu", "K7P2", "Demo Shop", "₹170", "https://example.com/o/K7P2"],
  ),
  utility(
    TEMPLATES.orderUpdate,
    "Update on your order #{{1}} at {{2}}: {{3}} Track it here: {{4}} Thank you!",
    ["K7P2", "Demo Shop", "It is ready for pickup.", "https://example.com/o/K7P2"],
  ),
  utility(
    TEMPLATES.newOrder,
    "New order #{{1}} from {{2}} ({{3}}). Items: {{4}}. Total: {{5}}. Open your dashboard to accept it: {{6}} Reply to this chat for shop commands.",
    ["K7P2", "Anu", "+919876543210", "1 × Biryani, 2 × Tea", "₹170", "https://example.com/admin"],
  ),
  utility(
    TEMPLATES.dailySummary,
    "Daily summary for {{1}} on {{2}}: {{3}} orders, total sales {{4}}. Top item: {{5}}. See full details in your dashboard.",
    ["Demo Shop", "9 Dec 2026", "23", "₹4,850", "Chicken Biryani"],
  ),
  {
    name: TEMPLATES.loginCode,
    language: "en",
    category: "AUTHENTICATION",
    components: [
      { type: "BODY", add_security_recommendation: true },
      { type: "FOOTER", code_expiration_minutes: 10 },
      { type: "BUTTONS", buttons: [{ type: "OTP", otp_type: "COPY_CODE", text: "Copy code" }] },
    ],
  },
];

const graph = (path: string) => `https://graph.facebook.com/${config.whatsapp.graphVersion}/${path}`;
const auth = () => ({ Authorization: `Bearer ${config.whatsapp.token}`, "Content-Type": "application/json" });

export interface TemplateStatus {
  name: string;
  status: string; // APPROVED | PENDING | REJECTED | MISSING
  reason?: string;
}

export async function templateStatuses(): Promise<TemplateStatus[]> {
  if (!config.whatsapp.token || !config.whatsapp.wabaId) throw new Error("Set WHATSAPP_TOKEN and WHATSAPP_WABA_ID first");
  const res = await fetch(graph(`${config.whatsapp.wabaId}/message_templates?fields=name,status,rejected_reason&limit=200`), { headers: auth() });
  const data = (await res.json()) as any;
  if (!res.ok) throw new Error(data?.error?.message ?? `Meta error ${res.status}`);
  const found = new Map<string, any>((data.data ?? []).map((t: any) => [t.name, t]));
  return TEMPLATE_DEFINITIONS.map((d) => {
    const t = found.get(d.name);
    return t ? { name: d.name, status: t.status, reason: t.rejected_reason && t.rejected_reason !== "NONE" ? t.rejected_reason : undefined } : { name: d.name, status: "MISSING" };
  });
}

/** Submits any templates that don't exist yet. Approval usually takes minutes to a few hours. */
export async function createMissingTemplates(): Promise<TemplateStatus[]> {
  const current = await templateStatuses();
  for (const s of current.filter((c) => c.status === "MISSING")) {
    const def = TEMPLATE_DEFINITIONS.find((d) => d.name === s.name)!;
    const res = await fetch(graph(`${config.whatsapp.wabaId}/message_templates`), { method: "POST", headers: auth(), body: JSON.stringify(def) });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as any;
      s.status = "ERROR";
      s.reason = err?.error?.error_user_msg ?? err?.error?.message ?? `Meta error ${res.status}`;
      console.error(`[templates] ${s.name}:`, s.reason);
    }
  }
  return templateStatuses().then((after) =>
    after.map((a) => current.find((c) => c.name === a.name && c.status === "ERROR") ?? a),
  );
}
