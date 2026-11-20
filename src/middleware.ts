import type { Request, RequestHandler } from "express";
import { jwtVerify } from "jose";
import { config } from "./config.js";
import { getDatabase } from "./db.js";

export type AppRole = "student" | "tutor" | "admin";
export type AuthUser = { id: string; email: string; role: AppRole };

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser;
    }
  }
}

const secret = new TextEncoder().encode(config.JWT_SECRET);

function bearerToken(request: Request): string | undefined {
  const [scheme, token] = request.headers.authorization?.split(" ") ?? [];
  return scheme?.toLowerCase() === "bearer" && token ? token : undefined;
}

export const verifyToken: RequestHandler = async (request, response, next) => {
  const token = bearerToken(request);
  if (!token) {
    response.status(401).json({ message: "Sign in to continue." });
    return;
  }
  let payload;
  try {
    ({ payload } = await jwtVerify(token, secret, { algorithms: ["HS256"] }));
  } catch {
    response.status(401).json({ message: "Your session token is missing or expired. Sign in again." });
    return;
  }
  if (typeof payload.sub !== "string" || typeof payload.email !== "string") {
    response.status(401).json({ message: "Your session token is not valid." });
    return;
  }
  const user = await getDatabase().collection("users").findOne(
    { email: payload.email },
    { projection: { role: 1 } },
  );
  if (!user || (user.role !== "student" && user.role !== "tutor" && user.role !== "admin")) {
    response.status(401).json({ message: "This account is no longer available." });
    return;
  }
  request.authUser = { id: payload.sub, email: payload.email, role: user.role };
  next();
};

function requireRole(...roles: AppRole[]): RequestHandler {
  return (request, response, next) => {
    if (!request.authUser) {
      response.status(401).json({ message: "Sign in to continue." });
      return;
    }
    if (!roles.includes(request.authUser.role)) {
      response.status(403).json({ message: "You don’t have permission to do that." });
      return;
    }
    next();
  };
}

export const verifyStudent = requireRole("student");
export const verifyTutor = requireRole("tutor");
export const verifyAdmin = requireRole("admin");
