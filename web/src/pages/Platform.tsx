import { useCallback, useEffect, useMemo, useState } from "react";
import { admin, money, SHOP_KEY, type PlatformShop } from "../api";
import Icon from "../components/Icon";

const TOKEN_KEY = "shopchat_admin_token";
const ago = (iso: string | null) => {
  if (!iso) return "No orders yet";
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return d <= 0 ? "Today" : d === 1 ? "Yesterday" : `${d} days ago`;
};

/** ShopChat team page: every shop with its numbers; open, pause or create shops. */
export default function Platform() {
  const token = (() => { try { return localStorage.getItem(TOKEN_KEY) ?? ""; } catch { return ""; } })();
  const client = useMemo(() => admin(token), [token]);
  const [shops, setShops] = useState<PlatformShop[] | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: "", phone: "" });

  const load = useCallback(() => client.platformShops().then(setShops).catch((e) => setError(e.message)), [client]);
  useEffect(() => { if (token) load(); }, [load, token]);

  if (!token || /team|log in/i.test(error)) {
    return (
      <div className="login-wrap"><div className="login-card">
        <h1 className="login-title">ShopChat team only</h1>
        <p className="muted">Log in with the team password on the dashboard login page, then come back here.</p>
        <a className="btn block" href="/admin">Go to login</a>
      </div></div>
    );
  }

  const open = (id: number) => { try { localStorage.setItem(SHOP_KEY, String(id)); } catch { /* */ } location.href = "/admin"; };
  const toggle = async (s: PlatformShop) => {
    const next = s.status === "active" ? "suspended" : "active";
    if (next === "suspended" && !confirm(`Pause ${s.name}? Its store stops taking orders and the owner can't log in.`)) return;
    try { await client.setShopStatus(s.id, next); load(); } catch (e: any) { setError(e.message); }
  };
  const create = async () => {
    try { await client.createShop(form.name.trim(), form.phone); setCreating(false); setForm({ name: "", phone: "" }); load(); } catch (e: any) { setError(e.message); }
  };

  const list = (shops ?? []).filter((s) => `${s.name} ${s.slug} ${s.ownerPhone}`.toLowerCase().includes(q.toLowerCase()));
  const active7 = (shops ?? []).filter((s) => s.lastOrderAt && Date.now() - new Date(s.lastOrderAt).getTime() < 7 * 86_400_000).length;
  const orders30 = (shops ?? []).reduce((a, s) => a + s.orders30, 0);
  const notSetUp = (shops ?? []).filter((s) => !s.onboarded || s.items === 0).length;

  return (
    <div className="platform">
      <header className="platform-head">
        <a href="/" className="wordmark"><span className="wm-mark"><Icon name="bag" size={18} /></span>ShopChat</a>
        <span className="platform-tag">Team</span>
        <span className="grow" />
        <a className="btn small light" href="/admin"><Icon name="store" size={15} />Dashboard</a>
      </header>
      <main className="content" style={{ margin: "0 auto" }}>
        <h1 className="platform-title">Shops</h1>
        <div className="stats">
          <div className="stat"><span>Shops</span><strong>{shops?.length ?? "–"}</strong></div>
          <div className="stat"><span>Got an order this week</span><strong>{shops ? active7 : "–"}</strong></div>
          <div className="stat"><span>Orders, last 30 days</span><strong>{shops ? orders30 : "–"}</strong></div>
          <div className="stat"><span>Not set up yet</span><strong style={{ color: notSetUp ? "var(--warn)" : undefined }}>{shops ? notSetUp : "–"}</strong></div>
        </div>
        <div className="toolbar">
          <div className="search" style={{ width: 300 }}><Icon name="search" /><input placeholder="Search shop, link or number" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <span className="grow" />
          <button className="btn" onClick={() => setCreating(true)}><Icon name="plus" size={16} />Add a shop</button>
        </div>
        {error && <div className="error"><Icon name="alert" />{error}</div>}
        <div className="card table-card"><div>
          <table>
            <thead><tr><th>Shop</th><th>Owner</th><th>Items</th><th>Orders (30 days)</th><th>Sales (30 days)</th><th>Last order</th><th>Status</th><th /></tr></thead>
            <tbody>
              {list.map((s) => (
                <tr key={s.id}>
                  <td><strong>{s.name}</strong><div className="muted" style={{ fontSize: ".8rem" }}>/s/{s.slug}</div></td>
                  <td><a href={`https://wa.me/${s.ownerPhone}`} target="_blank" rel="noreferrer">+{s.ownerPhone}</a></td>
                  <td className="tabular">{s.items === 0 ? <span className="badge amber">No menu</span> : s.items}</td>
                  <td className="tabular">{s.orders30}</td>
                  <td className="tabular">{money(s.sales30, s.currency)}</td>
                  <td>{ago(s.lastOrderAt)}</td>
                  <td><span className={`badge dot ${s.status === "active" ? "green" : "red"}`}>{s.status === "active" ? "Active" : "Paused"}</span></td>
                  <td className="right nowrap">
                    <button className="btn small light" onClick={() => open(s.id)}>Open</button>{" "}
                    <a className="icon-btn" href={`/s/${s.slug}`} target="_blank" rel="noreferrer" aria-label={`View ${s.name} store`}><Icon name="external" size={15} /></a>{" "}
                    <button className="btn small subtle" onClick={() => toggle(s)}>{s.status === "active" ? "Pause" : "Resume"}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {shops && list.length === 0 && <div className="empty"><strong>No shops found</strong></div>}
        {!shops && !error && <div className="skeleton" style={{ height: 200, margin: 16 }} />}
        </div>
      </main>
      {creating && (
        <div className="sheet-bg" onClick={() => setCreating(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head"><h2>Add a shop</h2><button className="icon-btn" aria-label="Close" onClick={() => setCreating(false)}><Icon name="x" /></button></div>
            <p className="muted" style={{ marginTop: 0 }}>For owners you're setting up yourself. They log in with a code sent to this WhatsApp number.</p>
            <label htmlFor="p-name">Shop name</label>
            <input id="p-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <label htmlFor="p-phone">Owner's WhatsApp number</label>
            <input id="p-phone" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="98765 43210" />
            <div className="spacer" />
            <button className="btn block" disabled={form.name.trim().length < 2 || form.phone.replace(/\D/g, "").length < 10} onClick={create}>Add shop</button>
          </div>
        </div>
      )}
    </div>
  );
}
