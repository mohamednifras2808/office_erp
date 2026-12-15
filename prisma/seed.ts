import { closeDb, getDb, newId } from "../src/server/db/client";
import { hashPassword } from "../src/server/password";
import { currentPeriodMonthIST } from "../src/lib/dates";

async function main() {
  const isDemo = process.argv.includes("--demo") || process.env.DEMO_MODE === "true";
  const db = await getDb();

  const users = [
    {
      username: "approver",
      operatorName: "Director Desk",
      email: "director@cordialsecurity.in",
      password: process.env.SEED_APPROVER_PASSWORD || "Cordial@Approver123",
      role: "APPROVER",
    },
    {
      username: "payroll",
      operatorName: "Payroll Officer",
      email: "payroll@cordialsecurity.in",
      password: process.env.SEED_PAYROLL_PASSWORD || "Cordial@Payroll123",
      role: "PAYROLL",
    },
    {
      username: "attendance",
      operatorName: "Field Supervisor",
      email: "attendance@cordialsecurity.in",
      password: process.env.SEED_ATTENDANCE_PASSWORD || "Cordial@Attend123",
      role: "ATTENDANCE",
    },
  ];

  for (const u of users) {
    await db.query(
      `INSERT INTO "User" ("id", "username", "operatorName", "email", "passwordHash", "role", "isActive", "createdAt", "updatedAt")
       VALUES ($1, $2, $3, $4, $5, $6::"OperatorRole", true, NOW(), NOW())
       ON CONFLICT ("username") DO NOTHING`,
      [newId(), u.username, u.operatorName, u.email, hashPassword(u.password), u.role]
    );
  }

  await db.query(
    `INSERT INTO "WorkspaceSettings" ("id", "workspaceName", "workspaceIcon", "operatorName", "demoMode", "updatedAt")
     VALUES ('default', 'Cordial Security Management & Services', 'shield', 'Director Desk', $1, NOW())
     ON CONFLICT ("id") DO UPDATE SET "demoMode" = EXCLUDED."demoMode", "updatedAt" = NOW()`,
    [isDemo]
  );

  if (!isDemo) {
    console.log("Production seed complete: operator accounts initialized, zero sample data seeded.");
    await closeDb();
    return;
  }

  // Demo mode: seed 72 clients & sites and 85 employees
  const existingClients = await db.query<{ count: string }>(
    `SELECT COUNT(*)::text AS "count" FROM "Client" WHERE "isDemo" = true`
  );
  if (Number(existingClients.rows[0]?.count ?? 0) > 0) {
    console.log("Demo data already present.");
    await closeDb();
    return;
  }

  const siteIds: string[] = [];
  const clientIds: string[] = [];

  for (let i = 1; i <= 72; i++) {
    const cId = newId();
    const sId = newId();
    clientIds.push(cId);
    siteIds.push(sId);

    await db.query(
      `INSERT INTO "Client" ("id", "name", "contactName", "contactPhone", "status", "isDemo", "createdAt", "updatedAt")
       VALUES ($1, $2, $3, $4, 'ACTIVE', true, NOW(), NOW())`,
      [cId, `Client Enterprise ${String(i).padStart(2, "0")}`, `Manager ${i}`, `98${String(10000000 + i)}`]
    );

    await db.query(
      `INSERT INTO "Site" ("id", "clientId", "name", "guardRate", "supervisorRate", "requiredGuards", "status", "isDemo", "createdAt", "updatedAt")
       VALUES ($1, $2, $3, '18500.00', '24000.00', 2, 'ACTIVE', true, NOW(), NOW())`,
      [sId, cId, `Site ${String(i).padStart(2, "0")} — Main Gate`]
    );
  }

  const periodMonth = currentPeriodMonthIST();
  const approverRes = await db.query<{ id: string }>(`SELECT "id" FROM "User" WHERE "username" = 'approver'`);
  const approverId = approverRes.rows[0]!.id;

  const runId = newId();
  await db.query(
    `INSERT INTO "PayrollRun" ("id", "periodMonth", "version", "status", "grossTotal", "deductionTotal", "netTotal", "isDemo", "createdAt", "updatedAt")
     VALUES ($1, $2, 1, 'DRAFT', '0.00', '0.00', '0.00', true, NOW(), NOW())`,
    [runId, periodMonth]
  );

  let totalNet = 0;
  for (let i = 1; i <= 85; i++) {
    const eId = newId();
    const sId = siteIds[(i - 1) % siteIds.length]!;
    const isSup = i % 10 === 0;
    const baseSalary = isSup ? "22000.00" : "16500.00";
    totalNet += Number(baseSalary);

    await db.query(
      `INSERT INTO "Employee" (
        "id", "name", "phone", "aadhaar", "classification", "status", "siteId",
        "salaryMode", "baseSalary", "dailyRate", "isDemo", "createdAt", "updatedAt"
      ) VALUES ($1, $2, $3, $4, $5::"EmployeeClassification", 'ACTIVE', $6, 'MONTHLY', $7, '0.00', true, NOW(), NOW())`,
      [
        eId,
        `${isSup ? "Supervisor" : "Guard"} ${String(i).padStart(2, "0")}`,
        `97${String(10000000 + i)}`,
        `41002200${String(1000 + i)}`,
        isSup ? "SUPERVISOR" : "GUARD",
        sId,
        baseSalary,
      ]
    );

    const lineId = newId();
    const paid = i <= 20 ? baseSalary : i <= 40 ? "8000.00" : "0.00";
    const status = i <= 20 ? "PAID" : i <= 40 ? "PARTIAL" : "UNPAID";
    await db.query(
      `INSERT INTO "PayrollLine" (
        "id", "payrollRunId", "employeeId", "siteId", "presentDays", "weeklyOffs",
        "basicPay", "grossPay", "netPay", "paidAmount", "status", "isDemo", "createdAt", "updatedAt"
      ) VALUES ($1, $2, $3, $4, 26, 4, $5, $5, $5, $6, $7::"PaymentStatus", true, NOW(), NOW())`,
      [lineId, runId, eId, sId, baseSalary, paid, status]
    );

    if (Number(paid) > 0) {
      await db.query(
        `INSERT INTO "SalaryPayment" (
          "id", "payrollLineId", "employeeId", "periodMonth", "amount", "paymentDate",
          "method", "note", "actorId", "isDemo", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, NOW(), 'BANK_TRANSFER', 'Demo salary disbursement', $6, true, NOW(), NOW())`,
        [newId(), lineId, eId, periodMonth, paid, approverId]
      );
    }
  }

  await db.query(
    `UPDATE "PayrollRun" SET "grossTotal" = $2, "netTotal" = $2 WHERE "id" = $1`,
    [runId, totalNet.toFixed(2)]
  );

  // Sample client invoices
  for (let i = 0; i < 10; i++) {
    const invId = newId();
    const totalAmount = "45000.00";
    const paidAmount = i < 4 ? "45000.00" : i < 7 ? "20000.00" : "0.00";
    const status = i < 4 ? "PAID" : i < 7 ? "PARTIAL" : "UNPAID";
    await db.query(
      `INSERT INTO "ClientInvoice" (
        "id", "clientId", "siteId", "periodMonth", "invoiceNumber", "totalAmount",
        "paidAmount", "status", "actorId", "isDemo", "createdAt", "updatedAt"
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::"PaymentStatus", $9, true, NOW(), NOW())`,
      [
        invId,
        clientIds[i]!,
        siteIds[i]!,
        periodMonth,
        `INV-DEMO-${String(i + 1).padStart(3, "0")}`,
        totalAmount,
        paidAmount,
        status,
        approverId,
      ]
    );
    if (Number(paidAmount) > 0) {
      await db.query(
        `INSERT INTO "ClientPayment" (
          "id", "clientInvoiceId", "clientId", "periodMonth", "amount", "paymentDate",
          "method", "note", "actorId", "isDemo", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, NOW(), 'BANK_TRANSFER', 'Demo client collection', $6, true, NOW(), NOW())`,
        [newId(), invId, clientIds[i]!, periodMonth, paidAmount, approverId]
      );
    }
  }

  console.log("Demo seed complete: 72 clients/sites and 85 employees seeded.");
  await closeDb();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
