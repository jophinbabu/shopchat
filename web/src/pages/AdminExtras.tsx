import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { admin, auth, money, type AdminOrder, type Category, type Customer, type Report, type Rider, type Shop, type Summary, type TemplateStatus } from "../api";
import Icon, { VEHICLE_ICON_NAME } from "../components/Icon";
import { VEHICLE_LABEL, directionsUrl, type Point } from "../geo";

type Client = ReturnType<typeof admin>;

// ---------------- Login ----------------
/** Owners log in with a 6-digit code sent to their WhatsApp. The ShopChat team uses the password. */
export function Login({ error: outerError, onLogin }: { error: string; onLogin: (token: string) => void }) {
  const [mode, setMode] = useState<"code" | "password">("code");
  const [phone, setPhone] = useState(() => { try { return localStorage.getItem("shopchat_owner_phone") ?? ""; } catch { return ""; } });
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
  const send = () => run(async () => {
    setSentTo((await auth.requestCode(phone)).sentTo);
    try { localStorage.setItem("shopchat_owner_phone", phone); } catch { /* private mode */ }
  });
  const verify = () => run(async () => onLogin((await auth.verifyCode(phone, code)).token));

  return (
    <div className="login-wrap">
      <div className="login-card">
        <a href="/" className="wordmark" aria-label="ShopChat home"><span className="wm-mark"><Icon name="bag" size={18} /></span>ShopChat</a>
        <h1 className="login-title">{mode === "password" ? "Team login" : sentTo ? "Enter your code" : "Log in to your shop"}</h1>
        {mode === "code" ? (
          !sentTo ? (
            <>
              <p className="muted" style={{ marginTop: 0 }}>We'll send a 6-digit code to your WhatsApp.</p>
              <label htmlFor="l-phone">Your WhatsApp number</label>
              <input id="l-phone" inputMode="tel" autoComplete="tel" placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && phone.replace(/\D/g, "").length >= 10 && send()} />
              <div className="spacer" />
              <button className="btn block" disabled={busy || phone.replace(/\D/g, "").length < 10} onClick={send}>{busy ? "Sending…" : "Send code"}</button>
            </>
          ) : (
            <>
              <p className="muted" style={{ marginTop: 0 }}>Sent to the WhatsApp number ending {sentTo.replace("…", "")}. It works for 10 minutes.</p>
              <input className="code-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} autoFocus aria-label="6-digit code"
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} onKeyDown={(e) => e.key === "Enter" && code.length === 6 && verify()} />
              <div className="spacer" />
              <button className="btn block" disabled={busy || code.length !== 6} onClick={verify}>{busy ? "Checking…" : "Log in"}</button>
              <div className="login-links">
                <button className="link-like" disabled={busy} onClick={() => { setCode(""); send(); }}>Send a new code</button>
                <button className="link-like" onClick={() => { setSentTo(""); setCode(""); }}>Change number</button>
              </div>
            </>
          )
        ) : (
          <>
            <label htmlFor="l-pw">Password</label>
            <input id="l-pw" type="password" value={password} onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && run(async () => onLogin((await auth.password(password)).token))} />
            <div className="spacer" />
            <button className="btn block" disabled={busy || !password} onClick={() => run(async () => onLogin((await auth.password(password)).token))}>Log in</button>
          </>
        )}
        {(error || outerError) && <div className="error"><Icon name="alert" />{error || outerError}</div>}
        <div className="login-foot">
          {mode === "code"
            ? <>New here? <a href="/start">Create your shop</a><button className="link-like muted" onClick={() => setMode("password")}>Team login</button></>
            : <button className="link-like" onClick={() => setMode("code")}>Shop owner? Log in with WhatsApp</button>}
        </div>
      </div>
    </div>
  );
}

// ---------------- Reports (day / week / month) ----------------
const todayStr = () => new Date().toLocaleDateString("en-CA");
const shortDate = (d: string, o: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", o);

function Delta({ pct }: { pct: number | null }) {
  if (pct === null) return <span className="delta up"><Icon name="trend" size={12} />new</span>;
  const cls = pct > 0 ? "up" : pct < 0 ? "down" : "flat";
  return <span className={`delta ${cls}`}>{pct > 0 ? "▲" : pct < 0 ? "▼" : "–"} {Math.abs(pct)}%</span>;
}

/** Simple SVG bar chart of revenue per day. */
function RevenueChart({ days, currency, period }: { days: Report["days"]; currency: string; period: "week" | "month" }) {
  const W = 700, H = 220, padL = 44, padB = 24, padT = 10;
  const max = Math.max(1, ...days.map((d) => d.revenue));
  const nice = (() => { const p = 10 ** Math.floor(Math.log10(max)); return Math.ceil(max / p) * p; })();
  const bw = (W - padL) / days.length;
  const y = (v: number) => padT + (H - padT - padB) * (1 - v / nice);
  const today = todayStr();
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Sales per day">
      {[0, .5, 1].map((f) => (
        <g key={f}>
          <line className="grid-line" x1={padL} x2={W} y1={y(nice * f)} y2={y(nice * f)} />
          <text x={padL - 6} y={y(nice * f) + 3} textAnchor="end">{money(nice * f, currency).replace(/\.00$/, "")}</text>
        </g>
      ))}
      {days.map((d, i) => {
        const h = Math.max(2, H - padB - y(d.revenue));
        const label = period === "week" ? shortDate(d.date, { weekday: "short" }) : (i % 5 === 0 || i === days.length - 1 ? String(Number(d.date.slice(8))) : "");
        return (
          <g key={d.date}>
            <rect className={`bar-rect ${d.revenue ? "" : "zero"}`} x={padL + i * bw + bw * .18} width={bw * .64} y={H - padB - h} height={h} rx={3} opacity={d.date > today ? .35 : 1}>
              <title>{`${shortDate(d.date, { weekday: "short", day: "numeric", month: "short" })}: ${money(d.revenue, currency)} · ${d.orders} orders`}</title>
            </rect>
            {label && <text x={padL + i * bw + bw / 2} y={H - 6} textAnchor="middle">{label}</text>}
          </g>
        );
      })}
    </svg>
  );
}

export function Reports({ client, currency }: { client: Client; currency: string }) {
  const [period, setPeriod] = useState<"day" | "week" | "month">("week");
  const [offset, setOffset] = useState(0);
  const [date, setDate] = useState(todayStr());
  const [r, setR] = useState<Report | null>(null);
  const [day, setDay] = useState<Summary | null>(null);
  const [error, setError] = useState("");
  const [from, setFrom] = useState(() => new Date(Date.now() - 6 * 86400_000).toLocaleDateString("en-CA"));
  const [to, setTo] = useState(todayStr());

  useEffect(() => {
    setError("");
    if (period === "day") client.summary(date).then(setDay).catch((e) => setError(e.message));
    else { setR(null); client.report(period, offset).then(setR).catch((e) => setError(e.message)); }
  }, [client, period, offset, date]);

  const exportPeriod = () => r && client.downloadCsv(r.start, new Date(new Date(`${r.end}T00:00:00Z`).getTime() - 86400_000).toISOString().slice(0, 10)).catch((e) => setError(e.message));
  const maxHour = Math.max(1, ...(day?.byHour ?? [1]));
  const topMax = Math.max(1, ...(r?.topItems.map((i) => i.revenue) ?? [1]));
  const prevName = period === "week" ? "last week" : "last month";

  return (
    <>
      <div className="toolbar">
        <div className="seg pills">
          {(["day", "week", "month"] as const).map((p) => (
            <button key={p} className={period === p ? "on" : ""} onClick={() => { setPeriod(p); setOffset(0); }}>{{ day: "Day", week: "Week", month: "Month" }[p]}</button>
          ))}
        </div>
        {period === "day" ? (
          <input type="date" style={{ maxWidth: 170 }} value={date} max={todayStr()} onChange={(e) => setDate(e.target.value)} />
        ) : (
          <div className="period-nav">
            <button className="icon-btn" aria-label="Previous" onClick={() => setOffset((o) => o - 1)}><Icon name="chevronLeft" /></button>
            <strong>{r?.label ?? "…"}</strong>
            <button className="icon-btn" aria-label="Next" disabled={offset >= 0} onClick={() => setOffset((o) => Math.min(0, o + 1))}><Icon name="chevronRight" /></button>
          </div>
        )}
        <span className="grow" />
        {period !== "day" && r && <button className="btn small light" onClick={exportPeriod}><Icon name="download" size={16} />Export CSV</button>}
      </div>
      {error && <div className="error"><Icon name="alert" />{error}</div>}

      {period === "day" && day && (
        <>
          <div className="stats">
            <div className="stat"><span>Sales</span><strong>{money(day.revenue, currency)}</strong></div>
            <div className="stat"><span>Orders</span><strong>{day.orders}</strong></div>
            <div className="stat"><span>Average order</span><strong>{money(day.average, currency)}</strong></div>
            <div className="stat"><span>Still open</span><strong>{day.open}</strong></div>
          </div>
          <div className="report-grid">
            <div className="panel">
              <div className="panel-head"><h3>Orders by hour</h3></div>
              <div className="panel-body">
                <div className="bars" aria-label="Orders per hour">
                  {day.byHour.map((n, h) => (
                    <div key={h} className="bar" title={`${h}:00 – ${n} orders`}>
                      <div style={{ height: `${(n / maxHour) * 100}%` }} />
                      {h % 3 === 0 && <small>{h}</small>}
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <div className="panel">
              <div className="panel-head"><h3>Details</h3></div>
              <div className="panel-body">
                <div className="kv"><span>Paid</span><span>{money(day.paid, currency)}</span></div>
                <div className="kv"><span>Unpaid</span><span>{money(Math.max(0, day.revenue - day.paid), currency)}</span></div>
                <div className="kv"><span>Pickup / Delivery</span><span>{day.pickup} / {day.delivery}</span></div>
                <div className="kv"><span>Cancelled</span><span>{day.cancelled}</span></div>
              </div>
            </div>
          </div>
          <div className="spacer" />
          <div className="panel">
            <div className="panel-head"><h3>Top items</h3></div>
            <div className="panel-body">
              {day.topItems.length === 0 && <p className="muted" style={{ margin: 0 }}>No orders on this day.</p>}
              {day.topItems.map((i, k) => (
                <div key={i.name} className="rank"><span className="r-n">{k + 1}</span><span className="r-name">{i.name}</span><span className="muted tabular">×{i.qty}</span><strong className="tabular">{money(i.revenue, currency)}</strong></div>
              ))}
            </div>
          </div>
        </>
      )}

      {period !== "day" && !r && !error && <div className="skeleton" style={{ height: 320 }} />}
      {period !== "day" && r && (
        <>
          <div className="stats">
            <div className="stat"><span>Sales</span><strong>{money(r.revenue, currency)}</strong><Delta pct={r.change.revenue} /><span className="vs">vs {money(r.previous.revenue, currency)} {prevName}</span></div>
            <div className="stat"><span>Orders</span><strong>{r.orders}</strong><Delta pct={r.change.orders} /><span className="vs">vs {r.previous.orders}</span></div>
            <div className="stat"><span>Average order</span><strong>{money(r.average, currency)}</strong><Delta pct={r.change.average} /><span className="vs">vs {money(r.previous.average, currency)}</span></div>
            <div className="stat"><span>Customers</span><strong>{r.customers}</strong><span className="vs" style={{ marginLeft: 0, display: "block", marginTop: 8 }}>{r.newCustomers} new · {r.returningCustomers} returning</span></div>
          </div>
          <div className="report-grid">
            <div className="panel">
              <div className="panel-head">
                <h3>Sales per day</h3>
                {r.busiestDay && <span className="muted" style={{ fontSize: ".84rem" }}>Best day: <strong style={{ color: "var(--text)" }}>{shortDate(r.busiestDay.date, { weekday: "short", day: "numeric", month: "short" })}</strong> · {money(r.busiestDay.revenue, currency)}</span>}
              </div>
              <div className="panel-body"><RevenueChart days={r.days} currency={currency} period={r.period} /></div>
            </div>
            <div className="panel">
              <div className="panel-head"><h3>Breakdown</h3></div>
              <div className="panel-body">
                <div className="kv"><span>UPI</span><span>{money(r.upi, currency)}</span></div>
                <div className="kv"><span>Cash</span><span>{money(r.cash, currency)}</span></div>
                <div className="kv"><span>Pickup orders</span><span>{r.pickup}</span></div>
                <div className="kv"><span>Delivery orders</span><span>{r.delivery}</span></div>
                <div className="kv"><span>Cancelled</span><span>{r.cancelled}</span></div>
                <div className="kv"><span>New customers</span><span>{r.newCustomers}</span></div>
                <div className="kv"><span>Returning customers</span><span>{r.returningCustomers}</span></div>
              </div>
            </div>
          </div>
          <div className="spacer" />
          <div className="panel">
            <div className="panel-head"><h3>Best-selling items</h3><span className="muted" style={{ fontSize: ".84rem" }}>by sales</span></div>
            <div className="panel-body">
              {r.topItems.length === 0 && <p className="muted" style={{ margin: 0 }}>No orders in this period.</p>}
              {r.topItems.map((i, k) => (
                <div key={i.name} className="rank">
                  <span className="r-n">{k + 1}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="r-name">{i.name}</div>
                    <div className="r-bar"><div style={{ width: `${(i.revenue / topMax) * 100}%` }} /></div>
                  </div>
                  <span className="muted tabular" style={{ width: 52, textAlign: "right" }}>×{i.qty}</span>
                  <strong className="tabular" style={{ width: 90, textAlign: "right" }}>{money(i.revenue, currency)}</strong>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      <div className="panel" style={{ marginTop: 16 }}>
        <div className="panel-head"><h3>Export orders (Excel / CSV)</h3></div>
        <div className="panel-body">
          <div className="row" style={{ alignItems: "end", flexWrap: "wrap" }}>
            <div><label style={{ marginTop: 0 }}>From</label><input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></div>
            <div><label style={{ marginTop: 0 }}>To</label><input type="date" value={to} max={todayStr()} onChange={(e) => setTo(e.target.value)} /></div>
            <div style={{ flex: "0 0 auto" }}><button className="btn" onClick={() => client.downloadCsv(from, to).catch((e) => setError(e.message))}><Icon name="download" size={16} />Download</button></div>
          </div>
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
        <input style={{ maxWidth: 280 }} placeholder="New category, e.g. Juices" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn" disabled={!name.trim()} onClick={() => client.addCategory(name.trim()).then((c) => { setCats(c); setName(""); }).catch((e) => setError(e.message))}><Icon name="plus" size={16} />Add</button>
        <span className="muted">The order here is the order on your store page.</span>
      </div>
      {error && <div className="error">{error}</div>}
      <div className="card" style={{ maxWidth: 720, padding: "4px 16px" }}>
        {cats.length === 0 && <div className="empty"><Icon name="tag" size={28} /><strong>No categories yet</strong>They are also created when you add items.</div>}
        {cats.map((c, i) => (
          <div key={c.id} className="row" style={{ padding: "10px 0", borderBottom: i === cats.length - 1 ? 0 : "1px solid var(--line)" }}>
            <div><strong>{c.name}</strong> <span className="muted">· {c.itemCount} items</span></div>
            <div style={{ textAlign: "right", flex: "0 0 auto", whiteSpace: "nowrap" }}>
              <button className="icon-btn" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up"><Icon name="up" size={16} /></button>{" "}
              <button className="icon-btn" disabled={i === cats.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><Icon name="down" size={16} /></button>{" "}
              <button className="btn small light" onClick={() => rename(c)}><Icon name="edit" size={15} />Rename</button>{" "}
              <button className="icon-btn" style={{ color: "var(--danger)" }} onClick={() => remove(c)} aria-label={`Delete ${c.name}`}><Icon name="trash" size={16} /></button>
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
        <div className="search" style={{ width: 280 }}><Icon name="search" /><input placeholder="Search name or number" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <span className="muted">{list.length} customers · {list.filter((c) => c.orders > 1).length} came back more than once</span>
      </div>
      {error && <div className="error">{error}</div>}
      <div className="card table-card"><div>
        <table>
          <thead><tr><th>Customer</th><th>Orders</th><th>Spent</th><th>Last order</th><th></th></tr></thead>
          <tbody>
            {shown.map((c) => (
              <tr key={c.phone}>
                <td><strong>{c.name}</strong> {c.orders > 2 && <span className="badge green">regular</span>}<div className="muted" style={{ fontSize: ".8rem" }}>+{c.phone}</div></td>
                <td>{c.orders}</td>
                <td>{money(c.spent, currency)}</td>
                <td>{new Date(c.lastOrderAt).toLocaleDateString()}</td>
                <td className="right"><a className="btn small light" href={`https://wa.me/${c.phone}`} target="_blank" rel="noreferrer"><Icon name="message" size={15} />Message</a></td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        {list.length === 0 && <div className="empty"><Icon name="users" size={28} /><strong>No customers yet</strong>Customers appear here after their first order.</div>}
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
        <button className="btn" onClick={() => window.print()}><Icon name="printer" size={16} />Print poster (A4)</button>
        {qr && <a className="btn light" href={qr} download={`${shop.slug}-qr.png`}><Icon name="download" size={16} />Download QR image</a>}
        <span className="muted">Stick it on the counter, the door or the delivery bags.</span>
      </div>
      <div className="poster" style={{ ["--brand" as string]: shop.themeColor }}>
        {shop.logoUrl && <img className="poster-logo" src={shop.logoUrl} alt="" />}
        <h1>{shop.name}</h1>
        {shop.tagline && <p className="poster-tag">{shop.tagline}</p>}
        <p className="poster-cta">Scan to order</p>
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
    <div class="c"><b>${order.fulfilment === "delivery" ? "DELIVERY" : "PICKUP"}</b></div>
    ${order.scheduledFor ? `<div class="note" style="text-align:center">FOR: ${esc(new Date(order.scheduledFor).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }))}</div>` : ""}<hr>
    <div>${esc(order.customerName)} · +${esc(order.customerPhone)}</div>
    ${order.fulfilment === "delivery" && order.address ? `<div>${esc(order.address)}</div>` : ""}
    ${order.fulfilment === "delivery" && order.distanceKm != null ? `<div>Distance: ${order.distanceKm} km</div>` : ""}
    ${order.rider ? `<div>Rider: ${esc(order.rider.name)} ${esc(order.rider.vehicleNumber ?? "")}</div>` : ""}
    ${order.fulfilment === "delivery" && order.lat != null && order.lng != null ? `<div style="word-break:break-all;font-size:10px">${esc(directionsUrl({ lat: order.lat, lng: order.lng }, shopPoint))}</div>` : ""}<hr>
    <table>${order.items.map((i) => `<tr><td>${i.qty} × ${esc(i.name)}${i.note ? `<br><b>&gt; ${esc(i.note)}</b>` : ""}</td><td class="r">${m(i.qty * i.unitPrice)}</td></tr>`).join("")}</table><hr>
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
    <div className="card settings-card" style={{ marginTop: 16 }}>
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
        <span className="muted" style={{ flex: 1, minWidth: 240 }}>Choose who takes an order when you tap “Send out”. The customer sees their name, vehicle and a call button.</span>
        <button className="btn" onClick={() => setEditing({ name: "", phone: "", vehicleType: "bike", vehicleNumber: "", isActive: true })}><Icon name="plus" size={16} />Add delivery person</button>
      </div>
      {error && !editing && <div className="error">{error}</div>}
      <div className="grid">
        {list.map((r) => (
          <div key={r.id} className="card rider-card" style={{ opacity: r.isActive ? 1 : 0.55 }}>
            <div className="rider-icon"><Icon name={VEHICLE_ICON_NAME[r.vehicleType] ?? "scooter"} size={22} /></div>
            <div style={{ flex: 1 }}>
              <strong>{r.name}</strong> {!r.isActive && <span className="badge">Off duty</span>}
              <div className="muted" style={{ fontSize: ".85rem" }}>{VEHICLE_LABEL[r.vehicleType]}{r.vehicleNumber ? ` · ${r.vehicleNumber}` : ""} · +{r.phone}</div>
            </div>
            <button className="btn small light" onClick={() => setEditing({ ...r, vehicleNumber: r.vehicleNumber ?? "" })}><Icon name="edit" size={15} />Edit</button>
          </div>
        ))}
      </div>
      {list.length === 0 && <div className="card empty"><Icon name="scooter" size={32} /><strong>No delivery staff yet</strong>Add yourself or your delivery person to start.</div>}

      {editing && (
        <div className="sheet-bg" onClick={() => setEditing(null)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head"><h2>{editing.id ? "Edit delivery person" : "Add delivery person"}</h2><button className="icon-btn" aria-label="Close" onClick={() => setEditing(null)}><Icon name="x" /></button></div>
            <label>Name</label>
            <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="e.g. Rahul" />
            <label>Phone (customers can call this number)</label>
            <input value={editing.phone} inputMode="tel" onChange={(e) => setEditing({ ...editing, phone: e.target.value })} placeholder="e.g. 98765 43210" />
            <label>Vehicle</label>
            <div className="seg">
              {VEHICLES.map((v) => (
                <button key={v} className={editing.vehicleType === v ? "on" : ""} onClick={() => setEditing({ ...editing, vehicleType: v })} title={VEHICLE_LABEL[v]}>
                  <Icon name={VEHICLE_ICON_NAME[v]} />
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
        <div className="sheet-head"><h2>Who is delivering #{order.code}?</h2><button className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="x" /></button></div>
        {order.distanceKm != null && <p className="muted" style={{ marginTop: 0 }}>{order.distanceKm} km · {order.address}</p>}
        {riders.map((r) => (
          <button key={r.id} className="btn block light rider-choice" onClick={() => onPick(r.id)}>
            <span className="rider-icon" style={{ width: 36, height: 36 }}><Icon name={VEHICLE_ICON_NAME[r.vehicleType] ?? "scooter"} /></span> {r.name}{r.vehicleNumber ? ` · ${r.vehicleNumber}` : ""}
          </button>
        ))}
        {riders.length === 0 && <p className="muted">No delivery staff on duty. Add them under Delivery staff.</p>}
        <button className="btn block" style={{ marginTop: 10 }} onClick={() => onPick(null)}>Send without choosing a person</button>
        <button className="btn block light" style={{ marginTop: 8 }} onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}
