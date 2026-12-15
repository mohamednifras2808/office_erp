import fs from "fs";
import path from "path";
import { closeDb, getDb, newId } from "../src/server/db/client";
import { type AuthUser } from "../src/server/auth";
import { hashPassword } from "../src/server/password";
import { exportFullJsonBackup, importFullJsonBackup } from "../src/server/services/backup";
import { createEmployee } from "../src/server/services/employees";
import { createClient, createSite } from "../src/server/services/clients";

async function main() {
  const tmpDir = path.resolve(process.cwd(), ".tmp-restore-rehearsal");
  fs.rmSync(tmpDir, { recursive: true, force: true });
  process.env.PGLITE_DATA_DIR = tmpDir;

  const db = await getDb();
  const actorId = newId();
  await db.query(
    `INSERT INTO "User" ("id", "username", "operatorName", "passwordHash", "role")
     VALUES ($1, 'rehearsal_admin', 'Rehearsal Admin', $2, 'APPROVER')`,
    [actorId, hashPassword("RehearsalPass123")]
  );
  const actor: AuthUser = {
    id: actorId,
    username: "rehearsal_admin",
    operatorName: "Rehearsal Admin",
    email: null,
    role: "APPROVER",
  };

  const client = await createClient({ name: "Rehearsal Client" }, actor);
  const site = await createSite({ clientId: client.id, name: "Rehearsal Site" }, actor);
  await createEmployee(
    { name: "Rehearsal Guard", phone: "9876543210", aadhaar: "123456789012", siteId: site.id },
    actor
  );

  const exported = await exportFullJsonBackup(actor);

  // Wipe and restore into the same isolated DB
  await db.query(`DELETE FROM "Employee"`);
  await db.query(`DELETE FROM "Site"`);
  await db.query(`DELETE FROM "Client"`);

  const restored = await importFullJsonBackup(exported, "Isolated restore rehearsal", actor);
  const reExported = await exportFullJsonBackup(actor);

  const empCount = await db.query<{ count: string }>(`SELECT COUNT(*)::text AS "count" FROM "Employee"`);
  await closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });

  if (
    restored.checksum !== exported.checksum ||
    Number(empCount.rows[0]?.count ?? 0) !== exported.rowCounts.employees ||
    reExported.rowCounts.clients !== exported.rowCounts.clients
  ) {
    console.error("Restore rehearsal failed parity check!");
    process.exit(1);
  }

  console.log(
    `Restore rehearsal PASSED: checksum=${restored.checksum.slice(0, 16)}..., employees=${empCount.rows[0]?.count}, clients=${reExported.rowCounts.clients}`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
