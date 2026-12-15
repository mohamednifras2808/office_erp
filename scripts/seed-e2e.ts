import fs from "fs";
import path from "path";
import { closeDb, getDb, newId } from "../src/server/db/client";
import { hashPassword } from "../src/server/password";

async function main() {
  const e2eDbDir = path.resolve(process.cwd(), ".tmp-e2e-db");
  fs.rmSync(e2eDbDir, { recursive: true, force: true });
  process.env.PGLITE_DATA_DIR = e2eDbDir;

  const db = await getDb();
  await db.query(
    `INSERT INTO "User" ("id", "username", "operatorName", "passwordHash", "role")
     VALUES ($1, 'e2e_admin', 'E2E Director', $2, 'APPROVER')
     ON CONFLICT ("username") DO NOTHING`,
    [newId(), hashPassword("E2EPass@123")]
  );
  await db.query(
    `INSERT INTO "WorkspaceSettings" ("id", "workspaceName", "workspaceIcon", "operatorName", "demoMode")
     VALUES ('default', 'Cordial Security Management & Services', 'shield', 'E2E Director', false)
     ON CONFLICT ("id") DO NOTHING`
  );
  await closeDb();
  console.log("E2E database seeded cleanly.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
