import path from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/libsql/migrator";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { client, db } from "./db.js";

/**
 * Brings the database up to date using the SQL files in server/drizzle.
 * Runs on every start; it only ever applies new migrations and never deletes data.
 * Change the schema with:  edit src/schema.ts  ->  npm run db:generate  ->  restart.
 */
const migrationsFolder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../drizzle");

export async function runMigrations() {
  const tables = new Set(
    (await client.execute("select name from sqlite_master where type='table'")).rows.map((r) => String(r.name)),
  );
  // Databases made by the old "db:push" setup already have the tables from 0000_init:
  // record that migration as done instead of trying to create the tables again.
  if (tables.has("shops") && !tables.has("__drizzle_migrations")) {
    const [baseline] = readMigrationFiles({ migrationsFolder });
    await client.batch(
      [
        "CREATE TABLE IF NOT EXISTS __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)",
        { sql: "INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)", args: [baseline.hash, baseline.folderMillis] },
      ],
      "write",
    );
    console.log("Database: existing tables recorded as migration 0000_init.");
  }
  await migrate(db, { migrationsFolder });
}

// `npm run db:migrate` runs this file directly.
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  await runMigrations();
  console.log("Database is up to date.");
}
