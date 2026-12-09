import Icon, { type IconName } from "../components/Icon";

/** ShopChat home page: for shop owners deciding whether to try it. */
export default function Landing() {
  return (
    <div className="landing">
      <header className="l-nav">
        <a href="/" className="wordmark"><span className="wm-mark"><Icon name="bag" size={18} /></span>ShopChat</a>
        <nav>
          <a href="#how">How it works</a>
          <a href="/admin">Log in</a>
          <a className="btn small" href="/start">Create your shop</a>
        </nav>
      </header>

      <section className="l-hero">
        <div className="l-hero-copy">
          <h1 className="display">Your shop's own order page. Orders arrive on WhatsApp.</h1>
          <p className="l-lead">
            Share one link. Customers pick from your menu, choose pickup or delivery and pay by UPI or cash.
            You get every order on WhatsApp, and the money goes straight to your bank. No commission on orders.
          </p>
          <div className="l-cta">
            <a className="btn l-btn" href="/start">Create your shop</a>
            <a className="btn light l-btn" href="/s/demo-shop">Try a demo shop</a>
          </div>
          <p className="l-small">Made for bakeries, hotels, tea shops, home kitchens and small grocery stores.</p>
        </div>

        <div className="l-hero-art" aria-hidden="true">
          <div className="l-ping"><Icon name="message" size={16} /><span><strong>New order #K7P2</strong> ₹290, pickup at 6:30 pm</span></div>
          <div className="l-bill"><div className="bill">
            <div className="bill-shop">Amma's Kitchen</div>
            <div className="bill-sub">Kozhikode</div>
            <div className="bill-code">#K7P2</div>
            <div className="bill-rows">
              <div><span>2 × Pazham pori</span><span>₹40</span></div>
              <div><span>1 × Chicken biryani (Full)</span><span>₹220</span></div>
              <div><span>2 × Sulaimani</span><span>₹30</span></div>
              <div className="bill-note">“Less spicy please”</div>
            </div>
            <div className="bill-total"><span>Total</span><span>₹290</span></div>
            <div className="bill-foot"><span>Pickup 6:30 pm</span><span className="bill-paid">Paid by UPI</span></div>
          </div></div>
        </div>
      </section>

      <section className="l-how" id="how">
        <h2 className="display">Ready in about ten minutes</h2>
        <ol className="l-steps">
          <li>
            <strong>Add your menu</strong>
            <p>Take a photo of your price board. ShopChat reads the items and prices, and you fix anything that's off.</p>
          </li>
          <li>
            <strong>Share your link</strong>
            <p>Post it on WhatsApp status and Instagram, and stick the printed QR code on your counter.</p>
          </li>
          <li>
            <strong>Take orders</strong>
            <p>New orders ring on your phone and appear on your dashboard. Accept, mark ready, done.</p>
          </li>
        </ol>
      </section>

      <section className="l-features">
        <h2 className="display">Built for how small shops work</h2>
        <div className="l-feature-list">
          {FEATURES.map((f) => (
            <div key={f.title} className="l-feature">
              <Icon name={f.icon} size={22} />
              <div><strong>{f.title}</strong><p>{f.text}</p></div>
            </div>
          ))}
        </div>
      </section>

      <section className="l-end">
        <h2 className="display">Start taking orders today</h2>
        <p>Free to start. You only need your shop's name and your WhatsApp number.</p>
        <a className="btn l-btn" href="/start">Create your shop</a>
      </section>

      <footer className="l-foot">
        <span className="wordmark"><span className="wm-mark"><Icon name="bag" size={16} /></span>ShopChat</span>
        <span className="grow" />
        <a href="/privacy">Privacy</a>
        <a href="/admin">Shop login</a>
      </footer>
    </div>
  );
}

const FEATURES: { icon: IconName; title: string; text: string }[] = [
  { icon: "upi", title: "UPI straight to your bank", text: "Customers pay with GPay, PhonePe or Paytm. Nothing in between, no waiting for payouts." },
  { icon: "calendar", title: "Pre-orders for cakes and catering", text: "Customers pick a date and time. Items can need a day's notice." },
  { icon: "box", title: "Stock that sells out by itself", text: "Set 20 biryanis and the item shows “Sold out” when they're gone." },
  { icon: "zap", title: "Busy mode", text: "One tap adds 30 minutes to ready times, or pauses delivery for an hour." },
  { icon: "scooter", title: "Delivery with map and rider", text: "Customers drop a pin. You see the distance, fee and directions, and they see who is coming." },
  { icon: "chart", title: "Daily, weekly and monthly sales", text: "Best sellers, busy days and returning customers, with an Excel export." },
];
