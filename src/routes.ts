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

