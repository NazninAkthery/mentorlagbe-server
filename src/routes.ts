import { Router, type Response } from "express";
import multer from "multer";
import Stripe from "stripe";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { config } from "./config.js";
import { getDatabase } from "./db.js";
import { verifyAdmin, verifyStudent, verifyToken, verifyTutor } from "./middleware.js";

export const router = Router();

const tuitionSchema = z.object({
  title: z.string().trim().min(5).max(120),
  subject: z.string().trim().min(2).max(60),
  classLevel: z.string().trim().min(2).max(60),
  mode: z.enum(["Online", "Offline"]),
  location: z.string().trim().min(2).max(120),
  monthlyFee: z.number().int().positive().max(1_000_000),
  daysPerWeek: z.number().int().min(1).max(7),
  bannerImage: z.string().url().refine((value) => ["http:", "https:"].includes(new URL(value).protocol)),
  description: z.string().trim().min(20).max(2000),
});

const profileSchema = z.object({
  name: z.string().trim().min(2).max(100),
  phone: z.string().trim().max(30).optional().default(""),
  bio: z.string().trim().max(1000).optional().default(""),
  image: z.union([
    z.literal(""),
    z.string().url().refine((value) => ["http:", "https:"].includes(new URL(value).protocol)),
  ]).optional().default(""),
});

const applicationSchema = z.object({
  tuitionId: z.string().refine(ObjectId.isValid, "Invalid tuition id."),
  studentPhone: z.string().trim().min(6).max(30),
  preferredSchedule: z.string().trim().min(3).max(300),
  studentNote: z.string().trim().max(1000).optional().default(""),
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_request, file, callback) => {
    if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.mimetype)) {
      callback(null, false);
      return;
    }
    callback(null, true);
  },
});

const stripe = config.STRIPE_SECRET_KEY ? new Stripe(config.STRIPE_SECRET_KEY) : undefined;

function serialized<T extends { _id: ObjectId }>(document: T) {
  const clean = { ...document } as T & { fixture?: boolean; fixtureKey?: string };
  delete clean.fixture;
  delete clean.fixtureKey;
  return { ...clean, _id: document._id.toString() };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function pathParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function badRequest(response: Response, message: string, issues?: unknown) {
  response.status(400).json({ message, ...(issues ? { issues } : {}) });
}

router.get("/api/tuitions", async (request, response) => {
  const search = typeof request.query.search === "string" ? request.query.search.trim().slice(0, 100) : "";
  const subject = typeof request.query.subject === "string" ? request.query.subject.slice(0, 60) : "";
  const classLevel = typeof request.query.classLevel === "string" ? request.query.classLevel.slice(0, 60) : "";
  const mode = request.query.mode === "Online" || request.query.mode === "Offline" ? request.query.mode : "";
  const page = Math.max(1, Number.parseInt(String(request.query.page ?? "1"), 10) || 1);
  const limit = Math.min(24, Math.max(1, Number.parseInt(String(request.query.limit ?? "9"), 10) || 9));
  const filter: Record<string, unknown> = { approvalStatus: "approved", isActive: true };
  if (search) {
    const matcher = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ title: matcher }, { subject: matcher }];
  }
  if (subject) filter.subject = subject;
  if (classLevel) filter.classLevel = classLevel;
  if (mode) filter.mode = mode;

  const collection = getDatabase().collection("tuitions");
  const [documents, total] = await Promise.all([
    collection.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
    collection.countDocuments(filter),
  ]);
  response.json({
    items: documents.map((document) => serialized(document as typeof documents[number] & { _id: ObjectId })),
    total,
    page,
    pages: Math.ceil(total / limit),
  });
});

router.get("/api/tuitions/mine", verifyToken, verifyTutor, async (request, response) => {
  const documents = await getDatabase().collection("tuitions")
    .find({ tutorEmail: request.authUser!.email })
    .sort({ createdAt: -1 })
    .toArray();
  response.json({ items: documents.map((document) => serialized(document as typeof documents[number] & { _id: ObjectId })) });
});

router.get("/api/tuitions/:id", async (request, response) => {
  const id = pathParam(request.params.id);
  if (!ObjectId.isValid(id)) {
    response.status(404).json({ message: "Tuition not found." });
    return;
  }
  const document = await getDatabase().collection("tuitions").findOne({
    _id: new ObjectId(id),
    approvalStatus: "approved",
    isActive: true,
  });
  if (!document) {
    response.status(404).json({ message: "Tuition not found." });
    return;
  }
  response.json({ item: serialized(document as typeof document & { _id: ObjectId }) });
});

router.post("/api/tuitions", verifyToken, verifyTutor, async (request, response) => {
  const parsed = tuitionSchema.safeParse(request.body);
  if (!parsed.success) {
    badRequest(response, "Check the tuition details and try again.", parsed.error.flatten());
    return;
  }
  const database = getDatabase();
  const tutor = await database.collection("users").findOne({ email: request.authUser!.email });
  if (!tutor) {
    response.status(401).json({ message: "Tutor account not found." });
    return;
  }
  if (tutor.plan !== "pro") {
    const postCount = await database.collection("tuitions").countDocuments({ tutorEmail: request.authUser!.email });
    if (postCount >= 2) {
      response.status(403).json({ message: "Free tutors can post up to two tuitions. Upgrade to Pro to post more." });
      return;
    }
  }
  const document = {
    ...parsed.data,
    tutorName: String(tutor.name),
    tutorEmail: request.authUser!.email,
    approvalStatus: "pending",
    isActive: true,
    createdAt: new Date(),
  };
  const result = await database.collection("tuitions").insertOne(document);
  response.status(201).json({ item: { ...document, _id: result.insertedId.toString() } });
});

router.patch("/api/tuitions/:id", verifyToken, verifyTutor, async (request, response) => {
  const id = pathParam(request.params.id);
  if (!ObjectId.isValid(id)) {
    response.status(404).json({ message: "Tuition not found." });
    return;
  }
  const collection = getDatabase().collection("tuitions");
  const listing = await collection.findOne({ _id: new ObjectId(id), tutorEmail: request.authUser!.email });
  if (!listing) {
    response.status(404).json({ message: "Tuition not found." });
    return;
  }
  const updates: Record<string, unknown> = {};
  if (typeof request.body.isActive === "boolean") updates.isActive = request.body.isActive;
  const editable = tuitionSchema.partial().safeParse(request.body);
  if (!editable.success) {
    badRequest(response, "Check the tuition details and try again.", editable.error.flatten());
    return;
  }
  Object.assign(updates, editable.data);
  if (Object.keys(editable.data).length > 0) updates.approvalStatus = "pending";
  if (!Object.keys(updates).length) {
    badRequest(response, "Provide valid tuition details to update.");
    return;
  }
  await collection.updateOne({ _id: listing._id }, { $set: updates });
  response.json({ message: "Tuition updated. Edited listings need admin approval again." });
});

router.delete("/api/tuitions/:id", verifyToken, verifyTutor, async (request, response) => {
  const id = pathParam(request.params.id);
  if (!ObjectId.isValid(id)) {
    response.status(404).json({ message: "Tuition not found." });
    return;
  }
  const result = await getDatabase().collection("tuitions").deleteOne({
    _id: new ObjectId(id),
    tutorEmail: request.authUser!.email,
  });
  if (!result.deletedCount) {
    response.status(404).json({ message: "Tuition not found." });
    return;
  }
  await getDatabase().collection("applications").deleteMany({ tuitionId: id });
  response.json({ message: "Tuition and its applications were removed." });
});

router.post("/api/applications", verifyToken, verifyStudent, async (request, response) => {
  const parsed = applicationSchema.safeParse(request.body);
  if (!parsed.success) {
    badRequest(response, "Check the application details and try again.", parsed.error.flatten());
    return;
  }
  const database = getDatabase();
  const tuition = await database.collection("tuitions").findOne({
    _id: new ObjectId(parsed.data.tuitionId),
    approvalStatus: "approved",
    isActive: true,
  });
  if (!tuition) {
    response.status(404).json({ message: "This tuition is no longer available." });
    return;
  }
  const student = await database.collection("users").findOne({ email: request.authUser!.email });
  try {
    const document = {
      tuitionId: tuition._id.toString(),
      tuitionTitle: tuition.title,
      subject: tuition.subject,
      monthlyFee: tuition.monthlyFee,
      tutorEmail: tuition.tutorEmail,
      tutorName: tuition.tutorName,
      studentName: String(student?.name ?? ""),
      studentEmail: request.authUser!.email,
      studentPhone: parsed.data.studentPhone,
      preferredSchedule: parsed.data.preferredSchedule,
      studentNote: parsed.data.studentNote,
      status: "pending",
      appliedAt: new Date(),
    };
    const result = await database.collection("applications").insertOne(document);
    response.status(201).json({ item: { ...document, _id: result.insertedId.toString() } });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === 11000) {
      response.status(409).json({ message: "You’ve already applied for this tuition." });
      return;
    }
    throw error;
  }
});

router.get("/api/applications/mine", verifyToken, verifyStudent, async (request, response) => {
  const documents = await getDatabase().collection("applications")
    .find({ studentEmail: request.authUser!.email })
    .sort({ appliedAt: -1 })
    .toArray();
  response.json({ items: documents.map((document) => serialized(document as typeof documents[number] & { _id: ObjectId })) });
});

router.get("/api/applications/received", verifyToken, verifyTutor, async (request, response) => {
  const documents = await getDatabase().collection("applications")
    .find({ tutorEmail: request.authUser!.email })
    .sort({ appliedAt: -1 })
    .toArray();
  response.json({ items: documents.map((document) => serialized(document as typeof documents[number] & { _id: ObjectId })) });
});

router.patch("/api/applications/:id", verifyToken, verifyTutor, async (request, response) => {
  const id = pathParam(request.params.id);
  if (!ObjectId.isValid(id) || !["accepted", "rejected"].includes(request.body.status)) {
    badRequest(response, "Choose an accepted or rejected status.");
    return;
  }
  const result = await getDatabase().collection("applications").updateOne(
    { _id: new ObjectId(id), tutorEmail: request.authUser!.email },
    { $set: { status: request.body.status } },
  );
  if (!result.matchedCount) {
    response.status(404).json({ message: "Application not found." });
    return;
  }
  response.json({ message: "Application status updated." });
});

router.delete("/api/applications/:id", verifyToken, verifyStudent, async (request, response) => {
  const id = pathParam(request.params.id);
  if (!ObjectId.isValid(id)) {
    response.status(404).json({ message: "Application not found." });
    return;
  }
  const result = await getDatabase().collection("applications").deleteOne({
    _id: new ObjectId(id),
    studentEmail: request.authUser!.email,
    status: "pending",
  });
  if (!result.deletedCount) {
    response.status(404).json({ message: "Only your pending applications can be cancelled." });
    return;
  }
  response.json({ message: "Application cancelled." });
});

router.get("/api/dashboard", verifyToken, async (request, response) => {
  const database = getDatabase();
  const email = request.authUser!.email;
  if (request.authUser!.role === "student") {
    const [total, pending, accepted, user] = await Promise.all([
      database.collection("applications").countDocuments({ studentEmail: email }),
      database.collection("applications").countDocuments({ studentEmail: email, status: "pending" }),
      database.collection("applications").countDocuments({ studentEmail: email, status: "accepted" }),
      database.collection("users").findOne({ email }, { projection: { plan: 1 } }),
    ]);
    response.json({ stats: [
      { label: "Applied tuitions", value: total },
      { label: "Accepted", value: accepted },
      { label: "Waiting to hear", value: pending },
      { label: "Current plan", value: user?.plan === "pro" ? "Pro" : "Free" },
    ] });
    return;
  }
  if (request.authUser!.role === "tutor") {
    const [total, approved, applicants, user] = await Promise.all([
      database.collection("tuitions").countDocuments({ tutorEmail: email }),
      database.collection("tuitions").countDocuments({ tutorEmail: email, approvalStatus: "approved", isActive: true }),
      database.collection("applications").countDocuments({ tutorEmail: email }),
      database.collection("users").findOne({ email }, { projection: { plan: 1 } }),
    ]);
    response.json({ stats: [
      { label: "Tuitions posted", value: total },
      { label: "Active & approved", value: approved },
      { label: "Applicants", value: applicants },
      { label: "Current plan", value: user?.plan === "pro" ? "Pro" : "Free" },
    ] });
    return;
  }
  const [users, tutors, pending, approved, revenue] = await Promise.all([
    database.collection("users").countDocuments({}),
    database.collection("users").countDocuments({ role: "tutor" }),
    database.collection("tuitions").countDocuments({ approvalStatus: "pending" }),
    database.collection("tuitions").countDocuments({ approvalStatus: "approved" }),
    database.collection("payments").aggregate([{ $group: { _id: null, total: { $sum: "$amount" } } }]).toArray(),
  ]);
  response.json({ stats: [
    { label: "Total users", value: users },
    { label: "Tutors", value: tutors },
    { label: "Pending / approved", value: `${pending} / ${approved}` },
    { label: "Stripe revenue", value: `$${Number(revenue[0]?.total ?? 0).toFixed(2)}` },
  ] });
});

router.get("/api/profile", verifyToken, async (request, response) => {
  const profile = await getDatabase().collection("users").findOne(
    { email: request.authUser!.email },
    { projection: { name: 1, phone: 1, bio: 1, image: 1, role: 1, plan: 1 } },
  );
  if (!profile) {
    response.status(404).json({ message: "Profile not found." });
    return;
  }
  response.json({ profile });
});

router.patch("/api/profile", verifyToken, async (request, response) => {
  const parsed = profileSchema.safeParse(request.body);
  if (!parsed.success) {
    badRequest(response, "Check your profile details and try again.", parsed.error.flatten());
    return;
  }
  await getDatabase().collection("users").updateOne(
    { email: request.authUser!.email },
    { $set: { ...parsed.data, updatedAt: new Date() } },
  );
  response.json({ message: "Profile updated." });
});

router.get("/api/admin/users", verifyToken, verifyAdmin, async (_request, response) => {
  const documents = await getDatabase().collection("users")
    .find({}, { projection: { name: 1, email: 1, role: 1, plan: 1, createdAt: 1, image: 1 } })
    .sort({ createdAt: -1 })
    .limit(200)
    .toArray();
  response.json({ items: documents.map((document) => serialized(document as typeof documents[number] & { _id: ObjectId })) });
});

router.patch("/api/admin/users/:email", verifyToken, verifyAdmin, async (request, response) => {
  const role = z.enum(["student", "tutor", "admin"]).safeParse(request.body.role);
  if (!role.success) {
    badRequest(response, "Choose a valid user role.");
    return;
  }
  const email = pathParam(request.params.email).toLowerCase();
  const result = await getDatabase().collection("users").updateOne({ email }, { $set: { role: role.data } });
  if (!result.matchedCount) {
    response.status(404).json({ message: "User not found." });
    return;
  }
  response.json({ message: "User role updated. Their next API request will use the new role." });
});

router.get("/api/admin/tuitions", verifyToken, verifyAdmin, async (_request, response) => {
  const documents = await getDatabase().collection("tuitions").find({}).sort({ createdAt: -1 }).limit(300).toArray();
  response.json({ items: documents.map((document) => serialized(document as typeof documents[number] & { _id: ObjectId })) });
});

router.patch("/api/admin/tuitions/:id", verifyToken, verifyAdmin, async (request, response) => {
  const id = pathParam(request.params.id);
  if (!ObjectId.isValid(id)) {
    response.status(404).json({ message: "Tuition not found." });
    return;
  }
  const status = z.enum(["approved", "rejected"]).safeParse(request.body.approvalStatus);
  if (!status.success) {
    badRequest(response, "Choose approved or rejected.");
    return;
  }
  const result = await getDatabase().collection("tuitions").updateOne(
    { _id: new ObjectId(id) },
    { $set: { approvalStatus: status.data } },
  );
  if (!result.matchedCount) {
    response.status(404).json({ message: "Tuition not found." });
    return;
  }
  response.json({ message: `Tuition ${status.data}.` });
});

router.get("/api/admin/payments", verifyToken, verifyAdmin, async (_request, response) => {
  const documents = await getDatabase().collection("payments").find({}).sort({ paidAt: -1 }).limit(300).toArray();
  response.json({ items: documents.map((document) => serialized(document as typeof documents[number] & { _id: ObjectId })) });
});

router.post("/api/payments/checkout", verifyToken, async (request, response) => {
  if (!stripe) {
    response.status(503).json({ message: "Stripe is not configured. Add server credentials to enable checkout." });
    return;
  }
  const role = z.enum(["student", "tutor"]).safeParse(request.body.role);
  if (!role.success || role.data !== request.authUser!.role) {
    response.status(403).json({ message: "This plan does not match your account role." });
    return;
  }
  const user = await getDatabase().collection("users").findOne({ email: request.authUser!.email });
  if (!user) {
    response.status(404).json({ message: "Account not found." });
    return;
  }
  if (user.plan === "pro") {
    response.status(409).json({ message: "Your account already has the Pro plan." });
    return;
  }
  const amount = role.data === "tutor" ? 15 : 10;
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer_email: request.authUser!.email,
    line_items: [{
      quantity: 1,
      price_data: {
        currency: "usd",
        unit_amount: amount * 100,
        recurring: { interval: "month" },
        product_data: { name: `MentorLagbe Pro for ${role.data}s` },
      },
    }],
    success_url: `${config.CLIENT_ORIGIN}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${config.CLIENT_ORIGIN}/payment/cancel`,
    metadata: {
      userEmail: request.authUser!.email,
      userName: String(user.name ?? ""),
      userRole: role.data,
      planName: "Pro",
      amount: String(amount),
      currency: "usd",
    },
  });
  if (!session.url) {
    response.status(502).json({ message: "Stripe did not return a checkout link." });
    return;
  }
  response.json({ url: session.url });
});

router.post("/api/images", verifyToken, upload.single("image"), async (request, response) => {
  if (!config.IMGBB_API_KEY) {
    response.status(503).json({ message: "ImgBB is not configured. Add the API key to the server environment." });
    return;
  }
  if (!request.file) {
    response.status(400).json({ message: "Choose an image to upload." });
    return;
  }
  const form = new FormData();
  form.append("image", new Blob([new Uint8Array(request.file.buffer)], { type: request.file.mimetype }), request.file.originalname);
  const uploadResponse = await fetch(`https://api.imgbb.com/1/upload?key=${encodeURIComponent(config.IMGBB_API_KEY)}`, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(15_000),
  });
  const result = await uploadResponse.json() as { success?: boolean; data?: { url?: string }; error?: { message?: string } };
  if (!uploadResponse.ok || !result.success || !result.data?.url) {
    response.status(502).json({ message: result.error?.message ?? "The image provider could not store this file." });
    return;
  }
  response.status(201).json({ url: result.data.url });
});

export { stripe };
