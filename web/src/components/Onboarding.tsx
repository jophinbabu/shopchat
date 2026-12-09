import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { admin, money, type AdminItem, type Shop } from "../api";
import Icon from "./Icon";

type Client = ReturnType<typeof admin>;
const STEPS = ["Your shop", "Menu", "Orders & payment", "Share"] as const;
const COLOURS = ["#1e6a3c", "#0f5c6e", "#7a2e8e", "#b3261e", "#c2620a", "#2b2b2b"];

/** First-run setup for a new shop: four short steps, each can be skipped and changed later in Settings. */
export default function Onboarding({ client, shop, onShop, onDone }: { client: Client; shop: Shop; onShop: (s: Shop) => void; onDone: (tab?: string) => void }) {
  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function save(patch: Partial<Shop> & { onboarded?: boolean }, next = true) {
    setSaving(true);
    setError("");
    try {
      onShop(await client.updateShop(patch));
      if (next) setStep((s) => s + 1);
      return true;
    } catch (e: any) {
      setError(e.message);
      return false;
    } finally {
      setSaving(false);
    }
  }
  async function finish(tab?: string) {
    if (await save({ onboarded: true }, false)) onDone(tab);
  }

  return (
    <div className="onboard">
      <div className="onboard-card">
        <header className="onboard-head">
          <span className="wordmark"><span className="wm-mark"><Icon name="bag" size={18} /></span>ShopChat</span>
          <button className="link-like muted" onClick={() => finish()}>Finish later</button>
        </header>
        <ol className="onboard-steps" aria-label="Setup steps">
          {STEPS.map((s, i) => (
            <li key={s} className={i < step ? "done" : i === step ? "current" : ""} aria-current={i === step ? "step" : undefined}>
              <span className="os-n">{i < step ? <Icon name="check" size={13} strokeWidth={3} /> : i + 1}</span><span className="os-l">{s}</span>
            </li>
          ))}
        </ol>
        {error && <div className="error"><Icon name="alert" />{error}</div>}
        {step === 0 && <StepShop client={client} shop={shop} saving={saving} onSave={(p) => save(p)} />}
        {step === 1 && <StepMenu client={client} currency={shop.currency} onNext={() => setStep(2)} />}
        {step === 2 && <StepOrders shop={shop} saving={saving} onSave={(p) => save(p)} />}
        {step === 3 && <StepShare shop={shop} saving={saving} onFinish={finish} />}
        {step > 0 && step < 3 && <button className="link-like onboard-back" onClick={() => setStep((s) => s - 1)}><Icon name="chevronLeft" size={16} />Back</button>}
      </div>
    </div>
  );
}

function StepShop({ client, shop, saving, onSave }: { client: Client; shop: Shop; saving: boolean; onSave: (p: Partial<Shop>) => void }) {
  const [name, setName] = useState(shop.name);
  const [tagline, setTagline] = useState(shop.tagline ?? "");
  const [logoUrl, setLogoUrl] = useState(shop.logoUrl ?? "");
  const [colour, setColour] = useState(shop.themeColor || COLOURS[0]);
  const [uploading, setUploading] = useState(false);
  return (
    <section className="onboard-body">
      <h2>How customers will see your shop</h2>
      <div className="row" style={{ alignItems: "flex-start" }}>
        <div style={{ flex: "0 0 auto" }}>
          <label className="logo-pick" style={{ ["--brand" as string]: colour }}>
            {logoUrl ? <img src={logoUrl} alt="" /> : <span>{uploading ? "…" : name.slice(0, 1) || "S"}</span>}
            <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={async (e) => {
              const f = e.target.files?.[0]; e.target.value = "";
              if (!f) return;
              setUploading(true);
              try { setLogoUrl((await client.uploadPhoto(f)).url); } finally { setUploading(false); }
            }} />
          </label>
          <small className="muted" style={{ display: "block", textAlign: "center", marginTop: 4 }}>Logo</small>
        </div>
        <div>
          <label htmlFor="o-name" style={{ marginTop: 0 }}>Shop name</label>
          <input id="o-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          <label htmlFor="o-tag">One line about your shop (optional)</label>
          <input id="o-tag" value={tagline} maxLength={80} placeholder="Home-style Malabar food since 2010" onChange={(e) => setTagline(e.target.value)} />
        </div>
      </div>
      <label>Colour</label>
      <div className="swatches" role="radiogroup" aria-label="Shop colour">
        {COLOURS.map((c) => (
          <button key={c} role="radio" aria-checked={colour === c} aria-label={c} className={`swatch ${colour === c ? "on" : ""}`} style={{ background: c }} onClick={() => setColour(c)} />
        ))}
      </div>
      <div className="onboard-actions">
        <button className="btn" disabled={saving || name.trim().length < 2} onClick={() => onSave({ name: name.trim(), tagline: tagline.trim() || null, logoUrl: logoUrl || null, themeColor: colour })}>
          {saving ? "Saving…" : "Save and continue"}
        </button>
      </div>
    </section>
  );
}

function StepMenu({ client, currency, onNext }: { client: Client; currency: string; onNext: () => void }) {
  const [items, setItems] = useState<AdminItem[]>([]);
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const load = () => client.items().then(setItems).catch(() => {});
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  async function add() {
    setError("");
    try {
      await client.createItem({ name: name.trim(), price: Number(price), isAvailable: true, variants: [], tags: [] });
      setName(""); setPrice(""); load();
    } catch (e: any) { setError(e.message); }
  }
  async function photo(file: File) {
    setReading(true); setError("");
    try {
      const { items: draft } = await client.readMenuPhoto(file);
      if (!draft.length) setError("Couldn't read items from that photo. Try a straight, well-lit photo, or add items below.");
      else { await client.commitMenu(draft); load(); }
    } catch (e: any) { setError(e.message); } finally { setReading(false); }
  }

  return (
    <section className="onboard-body">
      <h2>Add your menu</h2>
      <label className="photo-drop">
        <Icon name="camera" size={26} />
        <span><strong>{reading ? "Reading your menu… (up to 20 seconds)" : "Take a photo of your menu or price board"}</strong>
          <small>We read the items and prices for you. You can fix anything later under Items.</small></span>
        <input type="file" accept="image/*" capture="environment" hidden disabled={reading} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) photo(f); }} />
      </label>
      <p className="or-line"><span>or add items one by one</span></p>
      <div className="row add-row">
        <input aria-label="Item name" placeholder="Item, e.g. Chicken biryani" value={name} onChange={(e) => setName(e.target.value)} />
        <input aria-label="Price" type="number" min="0" inputMode="decimal" placeholder="Price" value={price} style={{ flex: "0 0 110px" }} onChange={(e) => setPrice(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && name.trim() && price !== "" && add()} />
        <button className="btn light" style={{ flex: "0 0 auto" }} disabled={!name.trim() || price === ""} onClick={add}><Icon name="plus" size={16} />Add</button>
      </div>
      {error && <div className="error"><Icon name="alert" />{error}</div>}
      {items.length > 0 && (
        <ul className="mini-menu">
          {items.slice(0, 8).map((i) => <li key={i.id}><span>{i.name}</span><span className="tabular">{money(i.price, currency)}</span></li>)}
          {items.length > 8 && <li className="muted">and {items.length - 8} more</li>}
        </ul>
      )}
      <div className="onboard-actions">
        <button className="btn" onClick={onNext}>{items.length ? `Continue with ${items.length} item${items.length > 1 ? "s" : ""}` : "Skip for now"}</button>
      </div>
    </section>
  );
}

function StepOrders({ shop, saving, onSave }: { shop: Shop; saving: boolean; onSave: (p: Partial<Shop>) => void }) {
  const [pickup, setPickup] = useState(shop.pickupEnabled);
  const [delivery, setDelivery] = useState(shop.deliveryEnabled);
  const [fee, setFee] = useState(String(shop.deliveryFee ?? 0));
  const [upi, setUpi] = useState(shop.upiId ?? "");
  const [cash, setCash] = useState(shop.cashEnabled);
  const [open, setOpen] = useState(shop.openTime ?? "");
  const [close, setClose] = useState(shop.closeTime ?? "");
  return (
    <section className="onboard-body">
      <h2>How customers get their order and pay</h2>
      <div className="choice-grid">
        <button className={`choice ${pickup ? "on" : ""}`} onClick={() => setPickup(!pickup)} aria-pressed={pickup}>
          <Icon name="store" /><span><strong>Pickup</strong><small>Customer collects</small></span>
        </button>
        <button className={`choice ${delivery ? "on" : ""}`} onClick={() => setDelivery(!delivery)} aria-pressed={delivery}>
          <Icon name="scooter" /><span><strong>Delivery</strong><small>You deliver</small></span>
        </button>
      </div>
      {delivery && (<><label htmlFor="o-fee">Delivery fee</label><input id="o-fee" type="number" min="0" value={fee} onChange={(e) => setFee(e.target.value)} style={{ maxWidth: 160 }} /></>)}
      {shop.currency === "INR" && (
        <>
          <label htmlFor="o-upi">Your UPI ID (customers pay you directly)</label>
          <input id="o-upi" value={upi} placeholder="shopname@okicici" onChange={(e) => setUpi(e.target.value.trim())} />
        </>
      )}
      <label className="switch" style={{ marginTop: 12 }}><input type="checkbox" checked={cash} onChange={(e) => setCash(e.target.checked)} /> Accept cash</label>
      <div className="row">
        <div><label htmlFor="o-open">Opens at</label><input id="o-open" type="time" value={open} onChange={(e) => setOpen(e.target.value)} /></div>
        <div><label htmlFor="o-close">Closes at</label><input id="o-close" type="time" value={close} onChange={(e) => setClose(e.target.value)} /></div>
      </div>
      <p className="hint">Leave the times empty if you take orders all day.</p>
      <div className="onboard-actions">
        <button className="btn" disabled={saving || (!pickup && !delivery) || (!cash && !upi)}
          onClick={() => onSave({ pickupEnabled: pickup, deliveryEnabled: delivery, deliveryFee: Number(fee || 0), upiId: upi || null, cashEnabled: cash, openTime: open || null, closeTime: close || null })}>
          {saving ? "Saving…" : "Save and continue"}
        </button>
      </div>
    </section>
  );
}

function StepShare({ shop, saving, onFinish }: { shop: Shop; saving: boolean; onFinish: (tab?: string) => void }) {
  const url = `${location.origin}/s/${shop.slug}`;
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => { QRCode.toDataURL(url, { width: 360, margin: 1 }).then(setQr); }, [url]);
  const wa = `https://wa.me/?text=${encodeURIComponent(`Order from ${shop.name} here: ${url}`)}`;
  return (
    <section className="onboard-body">
      <h2>Your shop is ready</h2>
      <p className="muted" style={{ marginTop: 0 }}>Share this link on WhatsApp and Instagram, or print the QR code for your counter.</p>
      <div className="share-box">
        {qr && <img src={qr} alt={`QR code for ${url}`} />}
        <div style={{ minWidth: 0 }}>
          <code className="share-url">{url.replace(/^https?:\/\//, "")}</code>
          <div className="share-actions">
            <button className="btn light small" onClick={() => navigator.clipboard?.writeText(url).then(() => setCopied(true))}><Icon name={copied ? "check" : "note"} size={15} />{copied ? "Copied" : "Copy link"}</button>
            <a className="btn light small" href={wa} target="_blank" rel="noreferrer"><Icon name="message" size={15} />Share on WhatsApp</a>
            <a className="btn light small" href={url} target="_blank" rel="noreferrer"><Icon name="external" size={15} />Open store</a>
          </div>
        </div>
      </div>
      <div className="onboard-actions">
        <button className="btn light" disabled={saving} onClick={() => onFinish("poster")}><Icon name="printer" size={16} />Print QR poster</button>
        <button className="btn" disabled={saving} onClick={() => onFinish()}>Go to my dashboard</button>
      </div>
    </section>
  );
}
