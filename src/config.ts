import { config as loadEnv } from "dotenv";
import { fileURLToPath } from "node:url";
import { z } from "zod";

// Resolve .env relative to this file, so the server works no matter which directory it starts from.
loadEnv({ path: fileURLToPath(new URL("../.env", import.meta.url)) });

const EnvSchema = z.object({
  WHOOP_CLIENT_ID: z.string().min(1),
  WHOOP_CLIENT_SECRET: z.string().min(1),
  WHOOP_REDIRECT_URI: z.string().url(),
  PORT: z.coerce.number().default(3000),
  // Where the Next.js dashboard runs; the Whoop OAuth callback sends the browser back here.
  WEB_URL: z.string().url().default("http://localhost:3001"),
});

// ANTHROPIC_API_KEY is read by the Anthropic SDK itself, so it isn't validated here.
export const config = EnvSchema.parse(process.env);
