import "dotenv/config";
import { z } from "zod";

const EnvSchema = z.object({
  WHOOP_CLIENT_ID: z.string().min(1),
  WHOOP_CLIENT_SECRET: z.string().min(1),
  WHOOP_REDIRECT_URI: z.string().url(),
  PORT: z.coerce.number().default(3000),
});

// ANTHROPIC_API_KEY is read by the Anthropic SDK itself, so it isn't validated here.
export const config = EnvSchema.parse(process.env);
