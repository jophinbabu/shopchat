import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "../db.js";

/** Photos are stored in the database (table "photos") and served at /uploads/<name>. */
export class UploadError extends Error {}

const MIME = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" } as const;

/** Detect the real image type from the file's first bytes (don't trust the browser's label). */
export function imageType(buf: Buffer): keyof typeof MIME | null {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "webp";
  return null;
}

export async function saveUpload(buf: Buffer): Promise<string> {
  const ext = imageType(buf);
  if (!ext) throw new UploadError("Upload a JPG, PNG or WEBP photo");
  if (buf.length > 3 * 1024 * 1024) throw new UploadError("Photo is too big (max 3 MB)");
  const name = `${randomBytes(12).toString("hex")}.${ext}`;
  await db.insert(schema.photos).values({ name, mime: MIME[ext], data: buf });
  return `/uploads/${name}`;
}

export async function getUpload(name: string) {
  if (!/^[a-f0-9]{24}\.(jpg|png|webp)$/.test(name)) return null;
  return db.query.photos.findFirst({ where: eq(schema.photos.name, name) });
}
