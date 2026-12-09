import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { admin, auth, money, type AdminOrder, type Category, type Customer, type Rider, type Shop, type Summary, type TemplateStatus } from "../api";
import { VEHICLE_ICON, VEHICLE_LABEL, directionsUrl, type Point } from "../geo";

type Client = ReturnType<typeof admin>;

// ---------------- Login ----------------
/** Log in with a 6-digit code sent to the owner's WhatsApp, or with the ADMIN_TOKEN password. */
export function Login({ error: outerError, onLogin }: { error: string; onLogin: (token: string) => void }) {
  const [mode, setMode] = useState<"code" | "password">("code");
  const [sentTo, setSentTo] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page" style={{ maxWidth: 420, paddingTop: 70 }}>
      <div className="card">
        <h2 style={{ marginTop: 0 }}>🛍️ ShopChat dashboard</h2>
        <div className="seg" style={{ marginBottom: 12 }}>
          <button className={mode === "code" ? "on" : ""} onClick={() => setMode("code")}>WhatsApp code</button>
          <button className={mode === "password" ? "on" : ""} onClick={() => setMode("password")}>Password</button>
        </div>

        {mode === "code" ? (
          !sentTo ? (
            <>
              <p className="muted" style={{ marginTop: 0 }}>We'll send a 6-digit code to the shop owner's WhatsApp.</p>
              <button className="btn block" disabled={busy} onClick={() => run(async () => setSentTo((await auth.requestCode()).sentTo))}>
                {busy ? "Sending…" : "Send me a code"}
              </button>
            </>
          ) : (
            <>
              <p className="muted" style={{ marginTop: 0 }}>Code sent to WhatsApp number ending {sentTo}.</p>
              <label>6-digit code</label>
              <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                onKeyDown={(e) => e.key === "Enter" && code.length === 6 && run(async () => onLogin((await auth.verifyCode(code)).token))} />
              <div className="spacer" />
              <button className="btn block" disabled={busy || code.length !== 6} onClick={() => run(async () => onLogin((await auth.verifyCode(code)).token))}>
                Log in
              </button>
              <button className="btn small light" style={{ marginTop: 8 }} disabled={busy} onClick={() => run(async () => { setCode(""); setSentTo((await auth.requestCode()).sentTo); })}>
                Send a new code
              </button>
            </>
          )
        ) : (
          <>
            <label>Password (ADMIN_TOKEN)</label>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && run(async () => onLogin((await auth.password(password)).token))} />
            <div className="spacer" />
            <button className="btn block" disabled={busy || !password} onClick={() => run(async () => onLogin((await auth.password(password)).token))}>Log in</button>
          </>
        )}
        {(error || outerError) && <div className="error">{error || outerError}</div>}
      </div>
    </div>
  );
}

// ---------------- Today (summary + export) ----------------
const todayStr = () => new Date().toLocaleDateString("en-CA");

export function Today({ client, currency }: { client: Client; currency: string }) {
  const [date, setDate] = useState(todayStr());
  const [s, setS] = useState<Summary | null>(null);
  const [from, setFrom] = useState(() => new Date(Date.now() - 6 * 86400_000).toLocaleDateString("en-CA"));
  const [to, setTo] = useState(todayStr());
  const [error, setError] = useState("");

  useEffect(() => {
    client.summary(date).then(setS).catch((e) => setError(e.message));
  }, [client, date]);

  const maxHour = Math.max(1, ...(s?.byHour ?? [1]));
  return (
    <>
      <div className="toolbar">
        <input type="date" style={{ maxWidth: 180 }} value={date} max={todayStr()} onChange={(e) => setDate(e.target.value)} />
        {date !== todayStr() && <button className="btn small light" onClick={() => setDate(todayStr())}>Today</button>}
      </div>
      {error && <div className="error">{error}</div>}
      {s && (
        <>
          <div className="stats">
            <div className="stat"><span>Sales</span><strong>{money(s.revenue, currency)}</strong></div>
            <div className="stat"><span>Orders</span><strong>{s.orders}</strong></div>
            <div className="stat"><span>Average order</span><strong>{money(s.average, currency)}</strong></div>
            <div className="stat"><span>Still open</span><strong>{s.open}</strong></div>
          </div>
          <div className="grid">
            <div className="card">
              <h3 style={{ marginTop: 0 }}>Top items</h3>
              {s.topItems.length === 0 && <p className="muted">No orders on this day.</p>}
              {s.topItems.map((i) => (
                <div key={i.name} className="row" style={{ padding: "4px 0" }}>
                  <span>{i.name}</span><span style={{ textAlign: "right" }}>×{i.qty} · {money(i.revenue, currency)}</span>
                </div>
              ))}
            </div>
            <div className="card">
              <h3 style={{ marginTop: 0 }}>Details</h3>
              <div className="row"><span>Paid</span><span style={{ textAlign: "right" }}>{money(s.paid, currency)}</span></div>
              <div className="row"><span>Unpaid</span><span style={{ textAlign: "right" }}>{money(Math.max(0, s.revenue - s.paid), currency)}</span></div>
              <div className="row"><span>Pickup / Delivery</span><span style={{ textAlign: "right" }}>{s.pickup} / {s.delivery}</span></div>
              <div className="row"><span>Cancelled</span><span style={{ textAlign: "right" }}>{s.cancelled}</span></div>
            </div>
            <div className="card">
              <h3 style={{ marginTop: 0 }}>Orders by hour</h3>
              <div className="bars" aria-label="Orders per hour">
                {s.byHour.map((n, h) => (
                  <div key={h} className="bar" title={`${h}:00 – ${n} orders`}>
                    <div style={{ height: `${(n / maxHour) * 100}%` }} />
                    {h % 3 === 0 && <small>{h}</small>}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
      <div className="card" style={{ marginTop: 14 }}>
        <h3 style={{ marginTop: 0 }}>Export orders (Excel / CSV)</h3>
        <div className="row" style={{ alignItems: "end" }}>
          <div><label>From</label><input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></div>
          <div><label>To</label><input type="date" value={to} max={todayStr()} onChange={(e) => setTo(e.target.value)} /></div>
          <div style={{ flex: "0 0 auto" }}><button className="btn" onClick={() => client.downloadCsv(from, to).catch((e) => setError(e.message))}>Download</button></div>
        </div>
      </div>
    </>
  );
}

// ---------------- Categories ----------------
export function Categories({ client }: { client: Client }) {
  const [cats, setCats] = useState<Category[]>([]);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(() => client.categories().then(setCats).catch((e) => setError(e.message)), [client]);
  useEffect(() => { load(); }, [load]);

  async function move(index: number, dir: -1 | 1) {
    const next = [...cats];
    const j = index + dir;
    if (j < 0 || j >= next.length) return;
    [next[index], next[j]] = [next[j], next[index]];
    setCats(next);
    await client.orderCategories(next.map((c) => c.id)).catch((e) => { setError(e.message); load(); });
  }
  async function rename(c: Category) {
    const n = prompt("New name", c.name)?.trim();
    if (!n || n === c.name) return;
    await client.renameCategory(c.id, n).then(load).catch((e) => setError(e.message));
  }
  async function remove(c: Category) {
    if (!confirm(`Delete category "${c.name}"? Its ${c.itemCount} item(s) move to "Other".`)) return;
    await client.deleteCategory(c.id).then(load).catch((e) => setError(e.message));
  }

  return (
    <>
      <div className="toolbar">
        <input style={{ maxWidth: 260 }} placeholder="New category, e.g. Juices" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn" disabled={!name.trim()} onClick={() => client.addCategory(name.trim()).then((c) => { setCats(c); setName(""); }).catch((e) => setError(e.message))}>Add</button>
        <span className="muted">The order here is the order on your store page.</span>
      </div>
      {error && <div className="error">{error}</div>}
      <div className="card" style={{ maxWidth: 640 }}>
        {cats.length === 0 && <p className="muted">No categories yet. They are also created when you add items.</p>}
        {cats.map((c, i) => (
          <div key={c.id} className="row" style={{ padding: "6px 0", borderBottom: "1px solid var(--line)" }}>
            <div><strong>{c.name}</strong> <span className="muted">· {c.itemCount} items</span></div>
            <div style={{ textAlign: "right", flex: "0 0 auto", whiteSpace: "nowrap" }}>
              <button className="btn small light" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">↑</button>{" "}
              <button className="btn small light" disabled={i === cats.length - 1} onClick={() => move(i, 1)} aria-label="Move down">↓</button>{" "}
              <button className="btn small light" onClick={() => rename(c)}>Rename</button>{" "}
              <button className="btn small danger" onClick={() => remove(c)}>Delete</button>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

// ---------------- Customers ----------------
export function Customers({ client, currency }: { client: Client; currency: string }) {
  const [list, setList] = useState<Customer[]>([]);
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  useEffect(() => { client.customers().then(setList).catch((e) => setError(e.message)); }, [client]);
  const shown = list.filter((c) => `${c.name} ${c.phone}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <div className="toolbar">
        <input style={{ maxWidth: 260 }} placeholder="Search name or number" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="muted">{list.length} customers · {list.filter((c) => c.orders > 1).length} came back more than once</span>
      </div>
      {error && <div className="error">{error}</div>}
      <div className="card" style={{ overflowX: "auto" }}>
        <table>
          <thead><tr><th>Customer</th><th>Orders</th><th>Spent</th><th>Last order</th><th></th></tr></thead>
          <tbody>
            {shown.map((c) => (
              <tr key={c.phone}>
                <td><strong>{c.name}</strong> {c.orders > 2 && <span className="badge green">regular</span>}<div className="muted" style={{ fontSize: ".8rem" }}>+{c.phone}</div></td>
                <td>{c.orders}</td>
                <td>{money(c.spent, currency)}</td>
                <td>{new Date(c.lastOrderAt).toLocaleDateString()}</td>
                <td><a className="btn small light" href={`https://wa.me/${c.phone}`} target="_blank" rel="noreferrer">WhatsApp</a></td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.length === 0 && <p className="muted">Customers appear here after their first order.</p>}
      </div>
    </>
  );
}

// ---------------- QR poster ----------------
export function Poster({ shop }: { shop: Shop }) {
  const storeUrl = `${location.origin}/s/${shop.slug}`;
  const [qr, setQr] = useState("");
  useEffect(() => {
    QRCode.toDataURL(storeUrl, { width: 640, margin: 1, errorCorrectionLevel: "M", color: { dark: "#111111", light: "#ffffff" } }).then(setQr);
  }, [storeUrl]);

  return (
    <>
      <div className="toolbar no-print">
        <button className="btn" onClick={() => window.print()}>🖨️ Print poster (A4)</button>
        {qr && <a className="btn light" href={qr} download={`${shop.slug}-qr.png`}>Download QR image</a>}
        <span className="muted">Stick it on the counter, the door or the delivery bags.</span>
      </div>
      <div className="poster" style={{ ["--brand" as string]: shop.themeColor }}>
        {shop.logoUrl && <img className="poster-logo" src={shop.logoUrl} alt="" />}
        <h1>{shop.name}</h1>
        {shop.tagline && <p className="poster-tag">{shop.tagline}</p>}
        <p className="poster-cta">Scan to order 📱</p>
        {qr && <img className="poster-qr" src={qr} alt={`QR code for ${storeUrl}`} />}
        <p className="poster-steps">1. Scan with your phone camera · 2. Pick your items · 3. Get updates on WhatsApp</p>
        <p className="poster-url">{storeUrl.replace(/^https?:\/\//, "")}</p>
      </div>
    </>
  );
}

// ---------------- Kitchen / receipt slip ----------------
/** Opens a small print window sized for 58/80 mm thermal printers (also fine on A4). */
export function printSlip(order: AdminOrder, shop: Pick<Shop, "name" | "currency">, shopPoint?: Point | null) {
  const w = window.open("", "_blank", "width=380,height=640");
  if (!w) return alert("Allow pop-ups to print order slips.");
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const m = (n: number) => esc(money(n, shop.currency));
  const time = new Date(order.createdAt).toLocaleString([], { dateStyle: "short", timeStyle: "short" });
  w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Order ${esc(order.code)}</title><style>
    @page { size: 80mm auto; margin: 4mm; }
    body { font: 13px/1.35 ui-monospace, Menlo, Consolas, monospace; width: 72mm; margin: 0 auto; color: #000; }
    h1 { font-size: 16px; text-align: center; margin: 0 0 2px; } .c { text-align: center; } .big { font-size: 22px; font-weight: 700; text-align: center; margin: 6px 0; }
    hr { border: 0; border-top: 1px dashed #000; margin: 6px 0; } table { width: 100%; border-collapse: collapse; } td { vertical-align: top; padding: 1px 0; } .r { text-align: right; white-space: nowrap; }
    .note { border: 1px solid #000; padding: 4px; margin-top: 6px; font-weight: 700; }
  </style></head><body>
    <h1>${esc(shop.name)}</h1><div class="c">${esc(time)}</div>
    <div class="big">#${esc(order.code)}</div>
    <div class="c"><b>${order.fulfilment === "delivery" ? "DELIVERY" : "PICKUP"}</b></div><hr>
    <div>${esc(order.customerName)} · +${esc(order.customerPhone)}</div>
    ${order.fulfilment === "delivery" && order.address ? `<div>${esc(order.address)}</div>` : ""}
    ${order.fulfilment === "delivery" && order.distanceKm != null ? `<div>Distance: ${order.distanceKm} km</div>` : ""}
    ${order.rider ? `<div>Rider: ${esc(order.rider.name)} ${esc(order.rider.vehicleNumber ?? "")}</div>` : ""}
    ${order.fulfilment === "delivery" && order.lat != null && order.lng != null ? `<div style="word-break:break-all;font-size:10px">${esc(directionsUrl({ lat: order.lat, lng: order.lng }, shopPoint))}</div>` : ""}<hr>
    <table>${order.items.map((i) => `<tr><td>${i.qty} × ${esc(i.name)}</td><td class="r">${m(i.qty * i.unitPrice)}</td></tr>`).join("")}</table><hr>
    <table>
      ${order.deliveryFee ? `<tr><td>Items</td><td class="r">${m(order.subtotal)}</td></tr><tr><td>Delivery</td><td class="r">${m(order.deliveryFee)}</td></tr>` : ""}
      <tr><td><b>TOTAL</b></td><td class="r"><b>${m(order.total)}</b></td></tr>
      <tr><td>Payment</td><td class="r">${order.paymentStatus === "paid" ? "PAID" : "NOT PAID"}</td></tr>
    </table>
    ${order.note ? `<div class="note">Note: ${esc(order.note)}</div>` : ""}
    <hr><div class="c">Thank you!</div>
    <script>window.onload = () => { window.print(); setTimeout(() => window.close(), 300); };<\/script>
  </body></html>`);
  w.document.close();
}

// ---------------- WhatsApp templates (Settings) ----------------
const TEMPLATE_LABEL: Record<string, string> = {
  shopchat_order_received: "Order received (to customer)",
  shopchat_order_update: "Order status update (to customer)",
  shopchat_new_order: "New order alert (to you)",
  shopchat_daily_summary: "Daily summary (to you)",
  shopchat_login_code: "Dashboard login code (to you)",
};

export function WhatsAppTemplates({ client }: { client: Client }) {
  const [list, setList] = useState<TemplateStatus[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const loaded = useRef(false);
  useEffect(() => {
    if (loaded.current) return;
    loaded.current = true;
    client.templates().then(setList).catch((e) => setError(e.message));
  }, [client]);

  const missing = list?.some((t) => t.status === "MISSING" || t.status === "ERROR");
  return (
    <div className="card" style={{ maxWidth: 560, marginTop: 14 }}>
      <h3 style={{ marginTop: 0 }}>WhatsApp message templates</h3>
      <p className="muted" style={{ fontSize: ".85rem", marginTop: 0 }}>
        WhatsApp allows normal messages only within 24 hours of a customer's last message. Order updates for people who ordered on the
        website need these Meta-approved templates. Approval usually takes minutes to a few hours.
      </p>
      {error && <div className="error">{error}</div>}
      {list?.map((t) => (
        <div key={t.name} className="row" style={{ padding: "4px 0" }}>
          <span>{TEMPLATE_LABEL[t.name] ?? t.name}</span>
          <span style={{ textAlign: "right" }}>
            <span className={`badge ${t.status === "APPROVED" ? "green" : t.status === "PENDING" ? "amber" : t.status === "MISSING" ? "" : "red"}`}>{t.status.toLowerCase()}</span>
            {t.reason && <div className="muted" style={{ fontSize: ".75rem" }}>{t.reason}</div>}
          </span>
        </div>
      ))}
      <div className="spacer" />
      <button className="btn" disabled={busy || (list !== null && !missing)}
        onClick={async () => { setBusy(true); setError(""); try { setList(await client.createTemplates()); } catch (e: any) { setError(e.message); } finally { setBusy(false); } }}>
        {busy ? "Submitting…" : missing ? "Set up WhatsApp templates" : "All templates submitted"}
      </button>{" "}
      <button className="btn light" onClick={() => client.templates().then(setList).catch((e) => setError(e.message))}>Refresh status</button>
    </div>
  );
}

// ---------------- Delivery staff ----------------
const VEHICLES = ["bike", "scooter", "cycle", "car", "walk"];
type RiderForm = { id?: number; name: string; phone: string; vehicleType: string; vehicleNumber: string; isActive: boolean };

export function Delivery({ client }: { client: Client }) {
  const [list, setList] = useState<Rider[]>([]);
  const [editing, setEditing] = useState<RiderForm | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => client.riders().then(setList).catch((e) => setError(e.message)), [client]);
  useEffect(() => { load(); }, [load]);

  async function save() {
    if (!editing) return;
    setError("");
    try {
      await client.saveRider({ ...editing, vehicleNumber: editing.vehicleNumber || null });
      setEditing(null);
      load();
    } catch (e: any) {
      setError(e.message);
    }
  }

  return (
    <>
      <div className="toolbar">
        <button className="btn" onClick={() => setEditing({ name: "", phone: "", vehicleType: "bike", vehicleNumber: "", isActive: true })}>+ Add delivery person</button>
        <span className="muted">Choose who takes an order when you tap “Out for delivery”. The customer sees their name, vehicle and a call button.</span>
      </div>
      {error && !editing && <div className="error">{error}</div>}
      <div className="grid">
        {list.map((r) => (
          <div key={r.id} className="card rider-card" style={{ opacity: r.isActive ? 1 : 0.55 }}>
            <div className="rider-icon">{VEHICLE_ICON[r.vehicleType] ?? "🛵"}</div>
            <div style={{ flex: 1 }}>
              <strong>{r.name}</strong> {!r.isActive && <span className="badge">off duty</span>}
              <div className="muted" style={{ fontSize: ".85rem" }}>{VEHICLE_LABEL[r.vehicleType]}{r.vehicleNumber ? ` · ${r.vehicleNumber}` : ""} · +{r.phone}</div>
            </div>
            <button className="btn small light" onClick={() => setEditing({ ...r, vehicleNumber: r.vehicleNumber ?? "" })}>Edit</button>
          </div>
        ))}
      </div>
      {list.length === 0 && <p className="muted">No delivery staff yet. Add yourself or your delivery boy to start.</p>}

      {editing && (
        <div className="sheet-bg" onClick={() => setEditing(null)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <h2>{editing.id ? "Edit delivery person" : "Add delivery person"}</h2>
            <label>Name</label>
            <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="e.g. Rahul" />
            <label>Phone (customers can call this number)</label>
            <input value={editing.phone} inputMode="tel" onChange={(e) => setEditing({ ...editing, phone: e.target.value })} placeholder="e.g. 98765 43210" />
            <label>Vehicle</label>
            <div className="seg">
              {VEHICLES.map((v) => (
                <button key={v} className={editing.vehicleType === v ? "on" : ""} onClick={() => setEditing({ ...editing, vehicleType: v })} title={VEHICLE_LABEL[v]}>
                  {VEHICLE_ICON[v]}
                </button>
              ))}
            </div>
            <small className="muted">{VEHICLE_LABEL[editing.vehicleType]}</small>
            {!["cycle", "walk"].includes(editing.vehicleType) && (
              <>
                <label>Vehicle number (optional)</label>
                <input value={editing.vehicleNumber} onChange={(e) => setEditing({ ...editing, vehicleNumber: e.target.value.toUpperCase() })} placeholder="e.g. KL-07-AB-1234" />
              </>
            )}
            <label className="switch" style={{ marginTop: 10 }}><input type="checkbox" checked={editing.isActive} onChange={(e) => setEditing({ ...editing, isActive: e.target.checked })} /> On duty (can be chosen for deliveries)</label>
            {error && <div className="error">{error}</div>}
            <div className="spacer" />
            <button className="btn block" disabled={!editing.name || !editing.phone} onClick={save}>Save</button>
            <button className="btn block light" style={{ marginTop: 8 }} onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </div>
      )}
    </>
  );
}

/** "Who is taking order #K7P2?" sheet shown when tapping Out for delivery. */
export function RiderPicker({ riders, order, onPick, onClose }: { riders: Rider[]; order: AdminOrder; onPick: (riderId: number | null) => void; onClose: () => void }) {
  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <h2>Who is delivering #{order.code}?</h2>
        {order.distanceKm != null && <p className="muted" style={{ marginTop: 0 }}>{order.distanceKm} km · {order.address}</p>}
        {riders.map((r) => (
          <button key={r.id} className="btn block light rider-choice" onClick={() => onPick(r.id)}>
            <span style={{ fontSize: 22 }}>{VEHICLE_ICON[r.vehicleType] ?? "🛵"}</span> {r.name}{r.vehicleNumber ? ` · ${r.vehicleNumber}` : ""}
          </button>
        ))}
        {riders.length === 0 && <p className="muted">No delivery staff on duty. Add them in the 🛵 Delivery tab.</p>}
        <button className="btn block" style={{ marginTop: 10 }} onClick={() => onPick(null)}>Send without choosing a person</button>
        <button className="btn block light" style={{ marginTop: 8 }} onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}
