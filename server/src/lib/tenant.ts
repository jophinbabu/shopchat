import { AsyncLocalStorage } from "node:async_hooks";

/** Which shop the current dashboard request is for (set by requireAdmin). */
export interface Tenant { shopId: number; isPlatform: boolean }
export const tenant = new AsyncLocalStorage<Tenant>();
export function currentTenant(): Tenant {
  const t = tenant.getStore();
  if (!t) throw new Error("No shop selected");
  return t;
}
