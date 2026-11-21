import express from "express";
import cors from "cors";
import { SignJWT } from "jose";
import { fromNodeHeaders, toNodeHandler } from "better-auth/node";
import { z } from "zod";
import { auth } from "./auth.js";
import { clientOrigins, config } from "./config.js";
import { getDatabase } from "./db.js";
import { router, stripe } from "./routes.js";
import { promoteAdmin } from "./promote-admin.js";
import { seed } from "./seed.js";

export const app = express();
const jwtSecret = new TextEncoder().encode(config.JWT_SECRET);

app.use(cors({
  origin: clientOrigins,
  credentials: true,
  methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
}));

app.get("/api/health", (_request, response) => {
  response.json({ status: "ok" });
});

app.post("/api/seed", async (request, response) => {
  if (request.header("x-seed-key") !== config.JWT_SECRET) {
    response.status(404).json({ message: "Not found." });
    return;
  }
  try {
    await seed();
    response.json({ message: "Database seeded." });
  } catch (error) {
    response.status(500).json({ message: error instanceof Error ? error.message : "Seed failed." });
  }
});

app.post("/api/promote-admin", async (request, response) => {
  if (request.header("x-seed-key") !== config.JWT_SECRET) {
    response.status(404).json({ message: "Not found." });
    return;
  }
  const email = request.header("x-admin-email");
  if (!email) {
    response.status(400).json({ message: "Provide x-admin-email." });
    return;
  }
  try {
    await promoteAdmin(email);
    response.json({ message: "Administrator promoted." });
  } catch (error) {
    response.status(500).json({ message: error instanceof Error ? error.message : "Promotion failed." });
  }
});

app.post("/api/stripe/webhook", express.raw({ type: "application/json" }), async (request, response) => {
  if (!stripe || !config.STRIPE_WEBHOOK_SECRET) {
    response.status(503).json({ message: "Stripe webhook is not configured." });
    return;
  }
  const signature = request.headers["stripe-signature"];
  if (typeof signature !== "string" || !Buffer.isBuffer(request.body)) {
    response.status(400).json({ message: "Invalid Stripe webhook request." });
    return;
  }

  let event: ReturnType<typeof stripe.webhooks.constructEvent>;
  try {
    event = stripe.webhooks.constructEvent(request.body, signature, config.STRIPE_WEBHOOK_SECRET);
  } catch {
    response.status(400).json({ message: "Stripe signature verification failed." });
    return;
  }

  if (event.type === "checkout.session.completed") {
    const checkout = event.data.object;
    const metadata = checkout.metadata;
    if (checkout.payment_status !== "paid" || !metadata?.userEmail ||
        (metadata.userRole !== "student" && metadata.userRole !== "tutor")) {
      response.status(400).json({ message: "The completed checkout is missing valid payment details." });
      return;
    }
    const database = getDatabase();
    const payment = {
      userEmail: metadata.userEmail,
      userName: metadata.userName ?? "",
      userRole: metadata.userRole,
      planName: metadata.planName ?? "Pro",
      amount: Number(metadata.amount),
      currency: metadata.currency ?? "usd",
      transactionId: String(checkout.subscription ?? checkout.payment_intent ?? checkout.id),
      stripeSessionId: checkout.id,
      paymentStatus: "paid",
      paidAt: new Date(),
    };
    if (!Number.isFinite(payment.amount) || payment.amount <= 0) {
      response.status(400).json({ message: "The completed checkout has an invalid amount." });
      return;
    }
    await database.collection("payments").updateOne(
      { stripeSessionId: checkout.id },
      { $setOnInsert: payment },
      { upsert: true },
    );
    const updatedUser = await database.collection("users").updateOne(
      { email: metadata.userEmail, role: metadata.userRole },
      { $set: { plan: "pro", updatedAt: new Date() } },
    );
    if (!updatedUser.matchedCount) {
      response.status(500).json({ message: "Payment was recorded but the account plan could not be updated." });
      return;
    }
  }

  response.json({ received: true });
});

app.all("/api/auth/*splat", toNodeHandler(auth));
app.use(express.json({ limit: "1mb" }));

app.post("/api/account/role", async (request, response) => {
  const body = z.object({ role: z.enum(["student", "tutor"]) }).safeParse(request.body);
  if (!body.success) {
    response.status(400).json({ message: "Choose student or tutor." });
    return;
  }
  const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
  if (!session) {
    response.status(401).json({ message: "Sign in to finish creating your account." });
    return;
  }
  const result = await getDatabase().collection("users").updateOne(
    { email: session.user.email, roleSelectedAt: { $exists: false } },
    { $set: { role: body.data.role, plan: "free", roleSelectedAt: new Date() } },
  );
  if (!result.matchedCount) {
    response.status(409).json({ message: "A role has already been selected for this account." });
    return;
  }
  response.json({ role: body.data.role });
});

app.get("/api/token", async (request, response) => {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
  if (!session) {
    response.status(401).json({ message: "Sign in to continue." });
    return;
  }
  const user = await getDatabase().collection("users").findOne(
    { email: session.user.email },
    { projection: { role: 1 } },
  );
  if (!user || (user.role !== "student" && user.role !== "tutor" && user.role !== "admin")) {
    response.status(403).json({ message: "This account does not have an active platform role." });
    return;
  }
  const token = await new SignJWT({ email: session.user.email })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(session.user.id)
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(jwtSecret);
  response.json({ token });
});

app.use(router);

app.use((error: unknown, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
  console.error("API request failed:", error);
  if (error instanceof Error && error.name === "MulterError") {
    response.status(400).json({ message: error.message });
    return;
  }
  response.status(500).json({ message: "The server could not complete this request." });
});
