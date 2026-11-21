import { app } from "./app.js";
import { config } from "./config.js";
import { closeDatabase, connectDatabase } from "./db.js";

async function start() {
  await connectDatabase();
  const server = app.listen(config.PORT, () => {
    console.log(`MentorLagbe API listening on port ${config.PORT}`);
  });

  const shutdown = () => {
    server.close(() => {
      void closeDatabase().then(() => process.exit(0));
    });
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

start().catch((error: unknown) => {
  console.error("Could not start the MentorLagbe API:", error);
  process.exitCode = 1;
});
