import { MongoClient } from "mongodb";
import { config } from "./config.js";

const client = new MongoClient(config.MONGODB_URI);
let connectPromise: Promise<void> | undefined;

export async function connectDatabase(): Promise<void> {
  if (!connectPromise) {
    connectPromise = client.connect().then(async () => {
      const database = client.db(config.MONGODB_DB);
      await Promise.all([
        database.collection("tuitions").createIndex({ approvalStatus: 1, isActive: 1, createdAt: -1 }),
        database.collection("tuitions").createIndex({ tutorEmail: 1, createdAt: -1 }),
        database.collection("applications").createIndex({ tuitionId: 1, studentEmail: 1 }, { unique: true }),
        database.collection("applications").createIndex({ tutorEmail: 1, appliedAt: -1 }),
        database.collection("payments").createIndex({ stripeSessionId: 1 }, { unique: true }),
        database.collection("payments").createIndex({ userEmail: 1, paidAt: -1 }),
      ]);
    });
  }
  await connectPromise;
}

export function getDatabase() {
  return client.db(config.MONGODB_DB);
}

export async function closeDatabase(): Promise<void> {
  await client.close();
}

export { client as mongoClient };
