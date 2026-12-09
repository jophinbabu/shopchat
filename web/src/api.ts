// Small typed wrapper around the ShopChat API.

export interface Variant { id: number; name: string; price: number }
export interface MenuItem {
  id: number;
  categoryId: number | null;
  name: string;
  description: string | null;
  price: number;
  photoUrl: string | null;
  isAvailable: boolean;
  variants: Variant[];
}
export interface ShopRules {
  openTime: string | null;
  closeTime: string | null;
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  deliveryFee: number;
  freeDeliveryAbove: number | null;
  minOrder: number;
  lat: number | null;
  lng: number | null;
  deliveryRadiusKm: number | null;
  feePerKm: number;
  prepMinutes: number;
}
export interface Branding { logoUrl: string | null; themeColor: string; tagline: string | null }
export interface ShopPublic extends ShopRules, Branding { name: string; slug: string; currency: string; isOpen: boolean; closedMessage: string | null; needsLocation: boolean; upiEnabled: boolean; cashEnabled: boolean }
export interface Menu {
  shop: ShopPublic;
  categories: { id: number; name: string }[];
  items: MenuItem[];
}
export interface PublicOrder {
  code: string;
  status: string;
  paymentStatus: string; // unpaid | claimed | paid
  paymentMethod: string; // cash | upi
  paymentRef: string | null;
  upiId: string | null;
  subtotal: number;
  deliveryFee: number;
  total: number;
  fulfilment: string;
  createdAt: string;
  currency: string;
  shopName: string;
  items: { itemId: number | null; name: string; qty: number; unitPrice: number }[];
  upiLink: string | null;
  shopSlug: string | null;
  shopPhone: string;
  distanceKm: number | null;
  hasLocation: boolean;
  eta: { at: string; minutes: number } | null;
  rider: { name: string; phone: string; vehicleType: string; vehicleNumber: string | null } | null;
}
export interface Rider { id: number; name: string; phone: string; vehicleType: string; vehicleNumber: string | null; isActive: boolean }
export interface AdminItem extends Omit<MenuItem, "variants"> { category: string | null; variants: Variant[] }
export interface AdminOrder {
  id: number;
  code: string;
  customerName: string;
  customerPhone: string;
  fulfilment: string;
  address: string | null;
  note: string | null;
  status: string;
  paymentStatus: string;
  subtotal: number;
  deliveryFee: number;
  total: number;
  createdAt: string;
  lat: number | null;
  lng: number | null;
  distanceKm: number | null;
  outForDeliveryAt: string | null;
  paymentMethod: string;
  paymentRef: string | null;
  rider: Rider | null;
  items: { id: number; name: string; qty: number; unitPrice: number }[];
}
export interface Shop extends ShopRules, Branding {
  id: number; slug: string; name: string; ownerPhone: string; currency: string; upiId: string | null; isOpen: boolean; timezone: string;
  dailySummary: boolean;
  cashEnabled: boolean;
}
export interface Category { id: number; name: string; sortOrder: number; itemCount: number }
export interface Customer { phone: string; name: string; orders: number; spent: number; lastOrderAt: string }
export interface Summary {
  date: string; orders: number; cancelled: number; open: number; revenue: number; average: number; paid: number;
  delivery: number; pickup: number; topItems: { name: string; qty: number; revenue: number }[]; byHour: number[];
}
export interface TemplateStatus { name: string; status: string; reason?: string }
export interface DraftItem { name: string; category?: string | null; description?: string | null; price?: number | null; variants: { name: string; price: number }[] }

async function request<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData)) headers.set("Content-Type", "application/json");
  if (token) headers.set("x-admin-token", token);
  const res = await fetch(path, { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data as T;
}

export const auth = {
  password: (password: string) => request<{ token: string }>("/api/auth/password", { method: "POST", body: JSON.stringify({ password }) }),
  requestCode: () => request<{ sentTo: string }>("/api/auth/code/request", { method: "POST", body: "{}" }),
  verifyCode: (code: string) => request<{ token: string }>("/api/auth/code/verify", { method: "POST", body: JSON.stringify({ code }) }),
  logout: (token: string) => request("/api/auth/logout", { method: "POST", body: "{}" }, token).catch(() => null),
};

export const api = {
  menu: (slug: string) => request<Menu>(`/api/shops/${slug}/menu`),
  placeOrder: (slug: string, body: unknown) =>
    request<PublicOrder>(`/api/shops/${slug}/orders`, { method: "POST", body: JSON.stringify(body) }),
  order: (code: string) => request<PublicOrder>(`/api/orders/${code}`),
  claimPaid: (code: string, ref: string) => request<PublicOrder>(`/api/orders/${code}/paid`, { method: "POST", body: JSON.stringify({ ref }) }),
};

export const admin = (token: string) => ({
  shop: () => request<Shop>("/api/admin/shop", {}, token),
  updateShop: (body: Partial<Shop>) => request<Shop>("/api/admin/shop", { method: "PATCH", body: JSON.stringify(body) }, token),
  items: () => request<AdminItem[]>("/api/admin/items", {}, token),
  createItem: (body: unknown) => request("/api/admin/items", { method: "POST", body: JSON.stringify(body) }, token),
  updateItem: (id: number, body: unknown) => request(`/api/admin/items/${id}`, { method: "PUT", body: JSON.stringify(body) }, token),
  setAvailable: (id: number, isAvailable: boolean) =>
    request(`/api/admin/items/${id}/availability`, { method: "PATCH", body: JSON.stringify({ isAvailable }) }, token),
  deleteItem: (id: number) => request(`/api/admin/items/${id}`, { method: "DELETE" }, token),
  readMenuPhoto: (file: File) => {
    const fd = new FormData();
    fd.append("photo", file);
    return request<{ items: DraftItem[] }>("/api/admin/menu-import", { method: "POST", body: fd }, token);
  },
  commitMenu: (items: DraftItem[]) =>
    request<{ created: number }>("/api/admin/menu-import/commit", { method: "POST", body: JSON.stringify({ items }) }, token),
  uploadPhoto: (file: File) => {
    const fd = new FormData();
    fd.append("photo", file);
    return request<{ url: string }>("/api/admin/uploads", { method: "POST", body: fd }, token);
  },
  orders: () => request<AdminOrder[]>("/api/admin/orders", {}, token),
  categories: () => request<Category[]>("/api/admin/categories", {}, token),
  addCategory: (name: string) => request<Category[]>("/api/admin/categories", { method: "POST", body: JSON.stringify({ name }) }, token),
  renameCategory: (id: number, name: string) => request(`/api/admin/categories/${id}`, { method: "PATCH", body: JSON.stringify({ name }) }, token),
  deleteCategory: (id: number) => request(`/api/admin/categories/${id}`, { method: "DELETE" }, token),
  orderCategories: (ids: number[]) => request("/api/admin/categories-order", { method: "PUT", body: JSON.stringify({ ids }) }, token),
  orderItems: (ids: number[]) => request("/api/admin/items-order", { method: "PUT", body: JSON.stringify({ ids }) }, token),
  customers: () => request<Customer[]>("/api/admin/customers", {}, token),
  summary: (date?: string) => request<Summary>(`/api/admin/summary${date ? `?date=${date}` : ""}`, {}, token),
  downloadCsv: async (from: string, to: string) => {
    const res = await fetch(`/api/admin/orders.csv?from=${from}&to=${to}`, { headers: { "x-admin-token": token } });
    if (!res.ok) throw new Error("Export failed");
    const url = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement("a"), { href: url, download: `orders-${from}-to-${to}.csv` });
    a.click();
    URL.revokeObjectURL(url);
  },
  templates: () => request<TemplateStatus[]>("/api/admin/whatsapp/templates", {}, token),
  createTemplates: () => request<TemplateStatus[]>("/api/admin/whatsapp/templates", { method: "POST", body: "{}" }, token),
  riders: () => request<Rider[]>("/api/admin/riders", {}, token),
  saveRider: (r: Omit<Rider, "id"> & { id?: number }) =>
    request<Rider>(r.id ? `/api/admin/riders/${r.id}` : "/api/admin/riders", { method: r.id ? "PUT" : "POST", body: JSON.stringify(r) }, token),
  updateOrder: (id: number, body: { status?: string; paymentStatus?: string; riderId?: number | null }) =>
    request<AdminOrder>(`/api/admin/orders/${id}`, { method: "PATCH", body: JSON.stringify(body) }, token),
});

export const money = (n: number, currency: string) =>
  currency === "INR" ? `₹${Number.isInteger(n) ? n : n.toFixed(2)}` : `${currency} ${n.toFixed(2)}`;

/** Same delivery-fee rule as the server (the server's number is final). */
export function deliveryFeeFor(shop: ShopRules, fulfilment: string, subtotal: number, distanceKm?: number | null) {
  if (fulfilment !== "delivery") return 0;
  if (shop.freeDeliveryAbove && subtotal >= shop.freeDeliveryAbove) return 0;
  const perKm = shop.feePerKm && distanceKm ? Math.ceil(shop.feePerKm * distanceKm) : 0;
  return (shop.deliveryFee || 0) + perKm;
}
