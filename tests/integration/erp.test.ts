import fs from "fs";
import path from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb, getDb, newId } from "@/server/db/client";
import { hashPassword, type AuthUser } from "@/server/auth";
import {
  createEmployee,
  deleteEmployee,
  listEmployees,
  updateEmployee,
} from "@/server/services/employees";
import { createClient, createSite, listClients } from "@/server/services/clients";
import { saveAttendanceGrid } from "@/server/services/attendance";
import { createAdvance } from "@/server/services/advances";
import {
  calculatePayrollDraft,
  lockPayrollRun,
  reopenPayrollRun,
} from "@/server/services/payroll";
import {
  createClientInvoice,
  recordClientPayment,
  recordSalaryPayment,
} from "@/server/services/payments";
import { exportFullJsonBackup, importFullJsonBackup } from "@/server/services/backup";

const TEST_DB_DIR = path.resolve(process.cwd(), ".tmp-integration-db");

let approver: AuthUser;
let payrollUser: AuthUser;

beforeAll(async () => {
  fs.rmSync(TEST_DB_DIR, { recursive: true, force: true });
  process.env.PGLITE_DATA_DIR = TEST_DB_DIR;
  const db = await getDb();

  const approverId = newId();
  const payrollId = newId();
  await db.query(
    `INSERT INTO "User" ("id", "username", "operatorName", "passwordHash", "role")
     VALUES ($1, 'int_approver', 'Int Approver', $2, 'APPROVER'),
            ($3, 'int_payroll', 'Int Payroll', $4, 'PAYROLL')`,
    [approverId, hashPassword("Pass@1234"), payrollId, hashPassword("Pass@1234")]
  );

  approver = {
    id: approverId,
    username: "int_approver",
    operatorName: "Int Approver",
    email: null,
    role: "APPROVER",
  };
  payrollUser = {
    id: payrollId,
    username: "int_payroll",
    operatorName: "Int Payroll",
    email: null,
    role: "PAYROLL",
  };
});

afterAll(async () => {
  await closeDb();
  fs.rmSync(TEST_DB_DIR, { recursive: true, force: true });
});

describe("Sentinel ERP end-to-end integration", () => {
  it("handles employee creation (minimal fields), optional PAN edit, and masking", async () => {
    const emp = await createEmployee(
      { name: "Vikram Singh", phone: "9811122233", aadhaar: "555566667777" },
      payrollUser
    );
    expect(emp.pan).toBeNull();
    expect(emp.aadhaar).toBe("XXXX XXXX 7777"); // masked for PAYROLL

    const updated = await updateEmployee(
      emp.id,
      { pan: "ABCDE1234F", baseSalary: "18000.00" },
      approver
    );
    expect(updated.pan).toBe("ABCDE1234F");
    expect(updated.aadhaar).toBe("5555 6666 7777"); // unmasked for APPROVER

    const del = await deleteEmployee(emp.id, "Created in error", approver);
    expect(del.mode).toBe("HARD_DELETED");
  });

  it("executes attendance -> advance -> payroll -> lock -> reopen -> partial/full/corrected payments -> backup round-trip", async () => {
    const client = await createClient({ name: "Apex Tech Park" }, approver);
    const site = await createSite(
      { clientId: client.id, name: "Gate A", guardRate: "20000.00" },
      approver
    );
    const emp = await createEmployee(
      {
        name: "Arjun Yadav",
        phone: "9822233344",
        aadhaar: "111122223333",
        siteId: site.id,
        classification: "GUARD",
        salaryMode: "MONTHLY",
        baseSalary: "15000.00",
      },
      approver
    );

    await saveAttendanceGrid(
      {
        periodMonth: "2026-11",
        siteId: site.id,
        rows: [
          {
            employeeId: emp.id,
            siteId: site.id,
            presentDays: 26,
            weeklyOffs: 4,
            extraDuties: 0,
            overtimeHours: 0,
          },
        ],
      },
      payrollUser
    );

    await createAdvance(
      {
        employeeId: emp.id,
        type: "ADVANCE",
        amount: "2000.00",
        monthlyEmi: "1000.00",
        effectiveDate: "2026-11-05",
        reason: "Festival advance",
      },
      payrollUser
    );

    const draft = await calculatePayrollDraft("2026-11", payrollUser);
    const line = draft.lines.find((l) => l.employeeId === emp.id)!;
    expect(line.grossPay).toBe("15000.00");
    expect(line.advanceDeduction).toBe("1000.00");
    expect(line.netPay).toBe("14000.00");

    const locked = await lockPayrollRun(draft.id, "lock-2026-11-v1", approver);
    expect(locked.status).toBe("LOCKED");

    // Duplicate lock rejected
    await expect(lockPayrollRun(draft.id, null, approver)).rejects.toThrow();

    // Partial, second, and correction salary payments
    const p1 = await recordSalaryPayment(
      line.id,
      {
        amount: "6000.00",
        paymentDate: "2026-12-01",
        method: "UPI",
        note: "First installment",
      },
      payrollUser
    );
    expect(p1.status).toBe("PARTIAL");

    const p2 = await recordSalaryPayment(
      line.id,
      {
        amount: "8000.00",
        paymentDate: "2026-12-05",
        method: "BANK_TRANSFER",
        note: "Final settlement",
      },
      payrollUser
    );
    expect(p2.status).toBe("PAID");

    const corr = await recordSalaryPayment(
      line.id,
      {
        amount: "-500.00",
        paymentDate: "2026-12-06",
        method: "BANK_TRANSFER",
        isCorrection: true,
        correctionReason: "Overpayment adjustment",
      },
      approver
    );
    expect(corr.paidAmount).toBe("13500.00");
    expect(corr.status).toBe("PARTIAL");

    // Client invoice + partial + full collection
    const inv = await createClientInvoice(
      { clientId: client.id, siteId: site.id, periodMonth: "2026-11", totalAmount: "40000.00" },
      payrollUser
    );
    const cp1 = await recordClientPayment(
      inv.id,
      { amount: "15000.00", paymentDate: "2026-12-02", method: "CHEQUE" },
      payrollUser
    );
    expect(cp1.status).toBe("PARTIAL");

    // Reopen payroll
    const reopened = await reopenPayrollRun(draft.id, "Need overtime adjustment", approver);
    expect(reopened.status).toBe("REOPENED");

    // Soft-delete safeguard when linked records exist
    const empDel = await deleteEmployee(emp.id, "Resigned", approver);
    expect(empDel.mode).toBe("ARCHIVED_TERMINATED");

    // Export & invalid import rollback test
    const backup = await exportFullJsonBackup(approver);
    const tampered = { ...backup, checksum: "0".repeat(64) };
    await expect(
      importFullJsonBackup(tampered, "Should fail checksum", approver)
    ).rejects.toThrow();

    // Valid import round-trip
    const restored = await importFullJsonBackup(backup, "Valid round-trip", approver);
    expect(restored.checksum).toBe(backup.checksum);
  });

  it("supports 85 employees and 72 clients with pagination and search", async () => {
    for (let i = 1; i <= 72; i++) {
      await createClient({ name: `Scale Client ${i}` }, approver);
    }
    for (let i = 1; i <= 85; i++) {
      await createEmployee(
        {
          name: `Scale Guard ${i}`,
          phone: `99${String(10000000 + i)}`,
          aadhaar: `88001100${String(1000 + i)}`,
        },
        approver
      );
    }

    const empPage1 = await listEmployees({ page: 1, pageSize: 25, actor: approver });
    expect(empPage1.items.length).toBe(25);
    expect(empPage1.total).toBeGreaterThanOrEqual(85);

    const empSearch = await listEmployees({ search: "Scale Guard 84", actor: approver });
    expect(empSearch.items.some((e) => e.name === "Scale Guard 84")).toBe(true);

    const clientPage1 = await listClients({ page: 1, pageSize: 25 });
    expect(clientPage1.items.length).toBe(25);
    expect(clientPage1.total).toBeGreaterThanOrEqual(72);
  });
});
