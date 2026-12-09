import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { auth, SHOP_KEY } from "../api";
import Icon from "../components/Icon";

/** Create a shop: name + WhatsApp number, confirmed with a 6-digit code. Then the setup steps open in the dashboard. */
export default function Signup() {
  const navigate = useNavigate();
  const [shopName, setShopName] = useState("");
  const [phone, setPhone] = useState("");
  const [website, setWebsite] = useState(""); // spam trap
  const [signup, setSignup] = useState<{ id: number; sentTo: string } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await fn(); } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }
  const start = () => run(async () => {
    const r = await auth.signup(shopName.trim(), phone, website);
    setSignup({ id: r.signupId, sentTo: r.sentTo });
  });
  const verify = () => run(async () => {
    const r = await auth.signupVerify(signup!.id, code);
    try {
      localStorage.setItem("shopchat_admin_token", r.token);
      localStorage.removeItem(SHOP_KEY);
      localStorage.setItem("shopchat_owner_phone", phone);
    } catch { /* private mode */ }
    navigate("/admin", { replace: true });
  });
  const phoneOk = phone.replace(/\D/g, "").length >= 10;

  return (
    <div className="login-wrap">
      <div className="login-card">
        <a href="/" className="wordmark" aria-label="ShopChat home"><span className="wm-mark"><Icon name="bag" size={18} /></span>ShopChat</a>
        {!signup ? (
          <>
            <h1 className="login-title">Create your shop</h1>
            <p className="muted" style={{ marginTop: 0 }}>Free to start. You'll add your menu next – a photo of your price board is enough.</p>
            <label htmlFor="s-name">Shop name</label>
            <input id="s-name" value={shopName} maxLength={80} placeholder="e.g. Amma's Kitchen" onChange={(e) => setShopName(e.target.value)} autoFocus />
            <label htmlFor="s-phone">Your WhatsApp number</label>
            <input id="s-phone" inputMode="tel" autoComplete="tel" placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && shopName.trim().length >= 2 && phoneOk && start()} />
            <p className="hint">New orders and your login codes come to this number.</p>
            <input className="hp" tabIndex={-1} autoComplete="off" aria-hidden="true" value={website} onChange={(e) => setWebsite(e.target.value)} name="website" />
            <div className="spacer" />
            <button className="btn block" disabled={busy || shopName.trim().length < 2 || !phoneOk} onClick={start}>{busy ? "Sending code…" : "Continue"}</button>
          </>
        ) : (
          <>
            <h1 className="login-title">Confirm your number</h1>
            <p className="muted" style={{ marginTop: 0 }}>We sent a 6-digit code to the WhatsApp number ending {signup.sentTo.replace("…", "")}.</p>
            <input className="code-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} autoFocus aria-label="6-digit code"
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} onKeyDown={(e) => e.key === "Enter" && code.length === 6 && verify()} />
            <div className="spacer" />
            <button className="btn block" disabled={busy || code.length !== 6} onClick={verify}>{busy ? "Checking…" : "Create shop"}</button>
            <div className="login-links">
              <button className="link-like" disabled={busy} onClick={() => { setCode(""); start(); }}>Send a new code</button>
              <button className="link-like" onClick={() => { setSignup(null); setCode(""); }}>Change details</button>
            </div>
          </>
        )}
        {error && <div className="error"><Icon name="alert" />{error}</div>}
        <div className="login-foot">Already have a shop? <a href="/admin">Log in</a></div>
      </div>
    </div>
  );
}
