import type { IncomingMessage, ServerResponse } from "node:http";
import type { Request, Response } from "express";
import { app } from "../src/app.js";
import { connectDatabase } from "../src/db.js";

export default async function handler(request: IncomingMessage, response: ServerResponse): Promise<void> {
  await connectDatabase();
  await app(request as unknown as Request, response as unknown as Response);
}
