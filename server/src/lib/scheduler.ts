import { config } from "../config.js";
import * as repo from "../repo.js";
import { dayRange, localDate, summarize } from "./reports.js";
import { localMinutes } from "./shopRules.js";
import { notifyOwnerSummary } from "./notify.js";

const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Which day to report and whether it's time, given the shop's hours. Exported for tests. */
export function summaryDue(
  shop: { openTime: string | null; closeTime: string | null; timezone: string; lastSummaryDate: string | null },
  now: Date,
): string | null {
  const trigger = toMin(shop.closeTime ?? "22:00");
  const nowMin = localMinutes(now, shop.timezone);
  if (nowMin < trigger || nowMin >= trigger + 60) return null; // send within an hour after closing
  const overnight = shop.openTime && shop.closeTime && toMin(shop.closeTime) < toMin(shop.openTime);
  const day = overnight ? localDate(new Date(now.getTime() - 12 * 3600_000), shop.timezone) : localDate(now, shop.timezone);
  return shop.lastSummaryDate === day ? null : day;
}

/** Checks every minute. Note: on Render's free plan the server sleeps when idle, so a summary can be skipped. */
export function startScheduler() {
  const tick = async () => {
    for (const shop of await repo.allActiveShops()) {
    if (!shop.dailySummary) continue;
    const day = summaryDue(shop, new Date());
    if (!day) continue;
    await repo.updateShop(shop.id, { lastSummaryDate: day }); // mark first, so it is never sent twice
    const { from, to } = dayRange(day, shop.timezone);
    const s = summarize(await repo.ordersBetween(shop.id, from, to), shop.timezone);
    const label = new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
    await notifyOwnerSummary(shop, label, s);
    console.log(`[summary] sent daily summary for ${shop.slug} ${day}`);
    }
  };
  setInterval(() => tick().catch((e) => console.error("[summary]", e)), 60_000).unref();
}
