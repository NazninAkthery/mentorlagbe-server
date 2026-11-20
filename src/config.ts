import "dotenv/config";
import { z } from "zod";

// MongoDB connection string: prefer the Vercel integration's variable, then our names.
process.env.MONGODB_URI = process.env.MONGO_MONGODB_URI
  || process.env.MONGO_MONGODB_URL
  || process.env.MONGODB_URI;

const configSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  CLIENT_ORIGIN: z.string().min(1).default("http://localhost:3000"),
  MONGODB_URI: z.string().min(1),
  MONGODB_DB: z.string().min(1).default("mentorlagbe"),
  BETTER_AUTH_SECRET: z.string().min(32).refine((value) => !value.startsWith("replace-with-")),
  BETTER_AUTH_URL: z.string().url(),
  JWT_SECRET: z.string().min(32).refine((value) => !value.startsWith("replace-with-")),
  STRIPE_SECRET_KEY: z.string().optional().default(""),
  STRIPE_WEBHOOK_SECRET: z.string().optional().default(""),
  IMGBB_API_KEY: z.string().optional().default(""),
  ADMIN_EMAIL: z.string().email().optional(),
});

export const config = configSchema.parse(process.env);

// CLIENT_ORIGIN may be a comma-separated list; the first entry is used for Stripe redirects.
export const clientOrigins = config.CLIENT_ORIGIN.split(",")
  .map((origin) => origin.trim().replace(/\/+$/, ""))
  .filter(Boolean);

for (const origin of clientOrigins) z.string().url().parse(origin);

config.CLIENT_ORIGIN = clientOrigins[0] ?? "http://localhost:3000";
