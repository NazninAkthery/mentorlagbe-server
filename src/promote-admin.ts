import { pathToFileURL } from "node:url";
import { closeDatabase, connectDatabase, getDatabase } from "./db.js";
import { config } from "./config.js";

export async function promoteAdmin(email: string) {
  await connectDatabase();
  const result = await getDatabase().collection("users").updateOne(
    { email: email.toLowerCase() },
    { $set: { role: "admin", roleSelectedAt: new Date(), updatedAt: new Date() } },
  );
  if (!result.matchedCount) throw new Error("No account found for " + email + ". Register the account before promoting it.");
  console.log(`Promoted ${email} to administrator.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!config.ADMIN_EMAIL) {
    console.error("Set ADMIN_EMAIL in server/.env first.");
    process.exitCode = 1;
  } else {
    promoteAdmin(config.ADMIN_EMAIL)
      .catch((error: unknown) => {
        console.error("Could not promote administrator:", error);
        process.exitCode = 1;
      })
      .finally(async () => closeDatabase());
  }
}
