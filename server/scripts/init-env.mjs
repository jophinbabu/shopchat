// Creates server/.env from .env.example the first time (works on Windows, Mac and Linux).
import { copyFileSync, existsSync } from "node:fs";
if (!existsSync(".env")) {
  copyFileSync(".env.example", ".env");
  console.log("Created server/.env – open it and set ADMIN_TOKEN, OWNER_PHONE and your keys.");
}
