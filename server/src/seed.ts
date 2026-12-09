import "dotenv/config";
import { db, schema } from "./db.js";
import { createItem, getShopBySlug } from "./repo.js";

/** Creates a demo shop with a few items so you can try the store straight away. */
const slug = process.env.DEFAULT_SHOP_SLUG ?? "demo-shop";

async function main() {
  if (await getShopBySlug(slug)) {
    console.log(`Shop "${slug}" already exists – skipping seed.`);
    return;
  }
  const [shop] = await db
    .insert(schema.shops)
    .values({
      slug,
      name: process.env.SHOP_NAME ?? "Demo Shop",
      ownerPhone: (process.env.OWNER_PHONE ?? "919999999999").replace(/\D/g, ""),
      currency: process.env.SHOP_CURRENCY ?? "INR",
      upiId: process.env.SHOP_UPI_ID || null,
    })
    .returning();

  await db.insert(schema.categories).values([
    { shopId: shop.id, name: "Snacks", sortOrder: 1 },
    { shopId: shop.id, name: "Meals", sortOrder: 2 },
    { shopId: shop.id, name: "Drinks", sortOrder: 3 },
  ]);

  const add = (name: string, category: string, price: number, extra: Partial<Parameters<typeof createItem>[1]> = {}) =>
    createItem(shop.id, { name, category, price, variants: [], ...extra });

  await add("Samosa (2 pcs)", "Snacks", 30);
  await add("Banana Fritters (Pazham Pori)", "Snacks", 20);
  await add("Chicken Biryani", "Meals", 140, {
    description: "Malabar style, with raita and pickle",
    variants: [
      { name: "Half", price: 140 },
      { name: "Full", price: 220 },
    ],
  });
  await add("Porotta (2 pcs)", "Meals", 30);
  await add("Lime Juice", "Drinks", 25);
  await add("Cold Coffee", "Drinks", 60, { isAvailable: false });
  console.log(`Seeded shop "${shop.name}" (${slug}) with 6 items.`);
}

main().then(() => process.exit(0));
