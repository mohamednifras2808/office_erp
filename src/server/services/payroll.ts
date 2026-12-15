import { getDb, newId, withTransaction } from "../db/client";
import { recordAuditEvent } from "../audit";
import type { AuthUser } from "../auth";
import { AppError } from "../errors";
import {
  addMoney,
  compareMoney,
  computePaymentStatus,
  divMoney,
  mulMoney,
  roundMoney,
  subMoney,
  toDecimal,
} from "@/lib/money";
import { daysInMonth } from "@/lib/dates";

export interface PayrollLineDTO {
  id: string;
  payrollRunId: string;
  employeeId: string;
  employeeName: string;
  classification: "GUARD" | "SUPERVISOR";
  siteId: string | null;
  siteName: string | null;
  presentDays: number;
  weeklyOffs: number;
  extraDuties: number;
  overtimeHours: number;
  basicPay: string;
  extraPay: string;
  overtimePay: string;
  grossPay: string;
  advanceDeduction: string;
  otherDeduction: string;
  netPay: string;
  paidAmount: string;
  pendingAmount: string;
  status: "UNPAID" | "PARTIAL" | "PAID";
  exceptions: string | null;
}

export interface PayrollRunDTO {
  id: string;
  periodMonth: string;
  version: number;
  status: "DRAFT" | "LOCKED" | "REOPENED";
  grossTotal: string;
  deductionTotal: string;
  netTotal: string;
  lockedAt: string | null;
  lockedById: string | null;
  reopenedAt: string | null;
  reopenedById: string | null;
  reopenReason: string | null;
  createdAt: string;
  updatedAt: string;
  lines: PayrollLineDTO[];
}

async function fetchPayrollRunWithLines(
  db: { query: Awaited<ReturnType<typeof getDb>>["query"] },
  runId: string
): Promise<PayrollRunDTO> {
  const runRes = await db.query<Record<string, unknown>>(
    `SELECT * FROM "PayrollRun" WHERE "id" = $1`,
    [runId]
  );
  const run = runRes.rows[0];
  if (!run) {
    throw new AppError("NOT_FOUND", "Payroll run not found", 404);
  }

  const linesRes = await db.query<Record<string, unknown>>(
    `SELECT l.*, e."name" AS "employeeName", e."classification", s."name" AS "siteName"
     FROM "PayrollLine" l
     JOIN "Employee" e ON e."id" = l."employeeId"
     LEFT JOIN "Site" s ON s."id" = l."siteId"
     WHERE l."payrollRunId" = $1
     ORDER BY e."name" ASC`,
    [runId]
  );

  return {
    id: String(run.id),
    periodMonth: String(run.periodMonth),
    version: Number(run.version),
    status: run.status as PayrollRunDTO["status"],
    grossTotal: roundMoney(String(run.grossTotal)),
    deductionTotal: roundMoney(String(run.deductionTotal)),
    netTotal: roundMoney(String(run.netTotal)),
    lockedAt: run.lockedAt ? new Date(String(run.lockedAt)).toISOString() : null,
    lockedById: run.lockedById ? String(run.lockedById) : null,
    reopenedAt: run.reopenedAt ? new Date(String(run.reopenedAt)).toISOString() : null,
    reopenedById: run.reopenedById ? String(run.reopenedById) : null,
    reopenReason: run.reopenReason ? String(run.reopenReason) : null,
    createdAt: new Date(String(run.createdAt)).toISOString(),
    updatedAt: new Date(String(run.updatedAt)).toISOString(),
    lines: linesRes.rows.map((l) => {
      const netPay = roundMoney(String(l.netPay));
      const paidAmount = roundMoney(String(l.paidAmount));
      const pending = subMoney(netPay, paidAmount);
      return {
        id: String(l.id),
        payrollRunId: String(l.payrollRunId),
        employeeId: String(l.employeeId),
        employeeName: String(l.employeeName),
        classification: l.classification as "GUARD" | "SUPERVISOR",
        siteId: l.siteId ? String(l.siteId) : null,
        siteName: l.siteName ? String(l.siteName) : null,
        presentDays: Number(l.presentDays),
        weeklyOffs: Number(l.weeklyOffs),
        extraDuties: Number(l.extraDuties),
        overtimeHours: Number(l.overtimeHours),
        basicPay: roundMoney(String(l.basicPay)),
        extraPay: roundMoney(String(l.extraPay)),
        overtimePay: roundMoney(String(l.overtimePay)),
        grossPay: roundMoney(String(l.grossPay)),
        advanceDeduction: roundMoney(String(l.advanceDeduction)),
        otherDeduction: roundMoney(String(l.otherDeduction)),
        netPay,
        paidAmount,
        pendingAmount: compareMoney(pending, "0") < 0 ? "0.00" : pending,
        status: l.status as "UNPAID" | "PARTIAL" | "PAID",
        exceptions: l.exceptions ? String(l.exceptions) : null,
      };
    }),
  };
}

export async function getLatestPayrollRun(periodMonth: string): Promise<{
  current: PayrollRunDTO | null;
  versions: Array<{ id: string; version: number; status: string; createdAt: string; lockedAt: string | null; reopenReason: string | null }>;
}> {
  const db = await getDb();
  const runsRes = await db.query<Record<string, unknown>>(
    `SELECT "id", "version", "status", "createdAt", "lockedAt", "reopenReason"
     FROM "PayrollRun"
     WHERE "periodMonth" = $1
     ORDER BY "version" DESC`,
    [periodMonth]
  );

  if (runsRes.rows.length === 0) {
    return { current: null, versions: [] };
  }

  const latestId = String(runsRes.rows[0]!.id);
  const current = await fetchPayrollRunWithLines(db, latestId);

  return {
    current,
    versions: runsRes.rows.map((r) => ({
      id: String(r.id),
      version: Number(r.version),
      status: String(r.status),
      createdAt: new Date(String(r.createdAt)).toISOString(),
      lockedAt: r.lockedAt ? new Date(String(r.lockedAt)).toISOString() : null,
      reopenReason: r.reopenReason ? String(r.reopenReason) : null,
    })),
  };
}

export async function calculatePayrollDraft(
  periodMonth: string,
  actor: AuthUser,
  ipAddress?: string | null
): Promise<PayrollRunDTO> {
  const monthDays = daysInMonth(periodMonth);

  return withTransaction(async (tx) => {
    const existingRes = await tx.query<{ id: string; version: number; status: string }>(
      `SELECT "id", "version", "status"
       FROM "PayrollRun"
       WHERE "periodMonth" = $1
       ORDER BY "version" DESC
       LIMIT 1`,
      [periodMonth]
    );
    const latest = existingRes.rows[0];
    if (latest?.status === "LOCKED") {
      throw new AppError(
        "CONFLICT",
        `Payroll for ${periodMonth} (v${latest.version}) is already LOCKED. Reopen it before recalculating.`,
        409
      );
    }

    let runId: string;
    let version = 1;
    if (latest && latest.status === "DRAFT") {
      runId = latest.id;
      version = latest.version;
      await tx.query(`DELETE FROM "PayrollLine" WHERE "payrollRunId" = $1`, [runId]);
    } else {
      version = latest ? latest.version + 1 : 1;
      runId = newId();
      await tx.query(
        `INSERT INTO "PayrollRun" ("id", "periodMonth", "version", "status", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, 'DRAFT'::"PayrollRunStatus", NOW(), NOW())`,
        [runId, periodMonth, version]
      );
    }

    // Load active employees (or employees with attendance this month)
    const empRes = await tx.query<{
      id: string;
      name: string;
      siteId: string | null;
      salaryMode: "MONTHLY" | "DAILY";
      baseSalary: string;
      dailyRate: string;
    }>(
      `SELECT "id", "name", "siteId", "salaryMode", "baseSalary", "dailyRate"
       FROM "Employee"
       WHERE "deletedAt" IS NULL AND "status" = 'ACTIVE'
       ORDER BY "name" ASC`
    );

    let grossTotal = "0.00";
    let deductionTotal = "0.00";
    let netTotal = "0.00";

    for (const emp of empRes.rows) {
      const attRes = await tx.query<{
        siteId: string;
        presentDays: string;
        weeklyOffs: string;
        extraDuties: string;
        overtimeHours: string;
      }>(
        `SELECT "siteId", "presentDays", "weeklyOffs", "extraDuties", "overtimeHours"
         FROM "AttendanceEntry"
         WHERE "employeeId" = $1 AND "periodMonth" = $2`,
        [emp.id, periodMonth]
      );

      let presentDays = 0;
      let weeklyOffs = 0;
      let extraDuties = 0;
      let overtimeHours = 0;
      let primarySiteId = emp.siteId;

      for (const a of attRes.rows) {
        presentDays += Number(a.presentDays);
        weeklyOffs += Number(a.weeklyOffs);
        extraDuties += Number(a.extraDuties);
        overtimeHours += Number(a.overtimeHours);
        if (!primarySiteId) primarySiteId = a.siteId;
      }

      const exceptions: string[] = [];
      if (attRes.rows.length === 0) {
        exceptions.push("Missing attendance entry");
      }

      const paidDays = Math.min(monthDays, presentDays + weeklyOffs);
      const effectiveDailyRate =
        emp.salaryMode === "DAILY"
          ? roundMoney(emp.dailyRate)
          : divMoney(roundMoney(emp.baseSalary), monthDays);

      const basicPay =
        emp.salaryMode === "MONTHLY"
          ? paidDays >= monthDays
            ? roundMoney(emp.baseSalary)
            : mulMoney(effectiveDailyRate, paidDays)
          : mulMoney(effectiveDailyRate, presentDays);

      const extraPay = mulMoney(effectiveDailyRate, extraDuties);
      const hourlyRate = divMoney(effectiveDailyRate, 8);
      const overtimePay = mulMoney(hourlyRate, overtimeHours);
      const grossPay = addMoney(addMoney(basicPay, extraPay), overtimePay);

      // Sum active advances / deductions up to remaining balance
      const advRes = await tx.query<{
        type: string;
        remaining: string;
        monthlyEmi: string;
      }>(
        `SELECT "type", "remaining", "monthlyEmi"
         FROM "Advance"
         WHERE "employeeId" = $1 AND "status" = 'ACTIVE'`,
        [emp.id]
      );

      let advanceDeduction = "0.00";
      let otherDeduction = "0.00";
      for (const adv of advRes.rows) {
        const emi = toDecimal(adv.monthlyEmi);
        const rem = toDecimal(adv.remaining);
        const deduct = emi.gt(0) && emi.lt(rem) ? emi : rem;
        const deductStr = roundMoney(deduct);
        if (adv.type === "ADVANCE" || adv.type === "LOAN") {
          advanceDeduction = addMoney(advanceDeduction, deductStr);
        } else {
          otherDeduction = addMoney(otherDeduction, deductStr);
        }
      }

      const totalDed = addMoney(advanceDeduction, otherDeduction);
      let netPay = subMoney(grossPay, totalDed);
      if (compareMoney(netPay, "0") < 0) {
        exceptions.push("Deductions exceed gross pay; net clamped to 0");
        netPay = "0.00";
      }

      grossTotal = addMoney(grossTotal, grossPay);
      deductionTotal = addMoney(deductionTotal, totalDed);
      netTotal = addMoney(netTotal, netPay);

      await tx.query(
        `INSERT INTO "PayrollLine" (
          "id", "payrollRunId", "employeeId", "siteId",
          "presentDays", "weeklyOffs", "extraDuties", "overtimeHours",
          "basicPay", "extraPay", "overtimePay", "grossPay",
          "advanceDeduction", "otherDeduction", "netPay", "paidAmount",
          "status", "exceptions", "createdAt", "updatedAt"
        ) VALUES (
          $1, $2, $3, $4,
          $5, $6, $7, $8,
          $9, $10, $11, $12,
          $13, $14, $15, '0.00',
          $16::"PaymentStatus", $17, NOW(), NOW()
        )`,
        [
          newId(),
          runId,
          emp.id,
          primarySiteId,
          presentDays.toFixed(2),
          weeklyOffs.toFixed(2),
          extraDuties.toFixed(2),
          overtimeHours.toFixed(2),
          basicPay,
          extraPay,
          overtimePay,
          grossPay,
          advanceDeduction,
          otherDeduction,
          netPay,
          computePaymentStatus(netPay, "0.00"),
          exceptions.length > 0 ? exceptions.join("; ") : null,
        ]
      );
    }

    await tx.query(
      `UPDATE "PayrollRun"
       SET "grossTotal" = $2, "deductionTotal" = $3, "netTotal" = $4, "updatedAt" = NOW()
       WHERE "id" = $1`,
      [runId, grossTotal, deductionTotal, netTotal]
    );

    const run = await fetchPayrollRunWithLines(tx, runId);

    await recordAuditEvent(tx, {
      entityType: "PayrollRun",
      entityId: runId,
      action: "CALCULATE_DRAFT",
      reason: `Calculated payroll draft v${version} for ${periodMonth}`,
      afterJson: {
        periodMonth,
        version,
        grossTotal,
        deductionTotal,
        netTotal,
        lineCount: run.lines.length,
      },
      actorId: actor.id,
      actorName: actor.operatorName,
      ipAddress,
    });

    return run;
  });
}

export async function lockPayrollRun(
  runId: string,
  idempotencyKey: string | null | undefined,
  actor: AuthUser,
  ipAddress?: string | null
): Promise<PayrollRunDTO> {
  return withTransaction(async (tx) => {
    if (idempotencyKey) {
      const idemRes = await tx.query<{ id: string }>(
        `SELECT "id" FROM "PayrollRun" WHERE "idempotencyKey" = $1`,
        [idempotencyKey]
      );
      if (idemRes.rows[0]) {
        return fetchPayrollRunWithLines(tx, idemRes.rows[0].id);
      }
    }

    const runRes = await tx.query<{ id: string; periodMonth: string; version: number; status: string }>(
      `SELECT "id", "periodMonth", "version", "status" FROM "PayrollRun" WHERE "id" = $1`,
      [runId]
    );
    const run = runRes.rows[0];
    if (!run) {
      throw new AppError("NOT_FOUND", "Payroll run not found", 404);
    }
    if (run.status === "LOCKED") {
      throw new AppError("CONFLICT", "Payroll run is already locked", 409);
    }
    if (run.status !== "DRAFT") {
      throw new AppError("CONFLICT", "Only DRAFT payroll runs can be locked", 409);
    }

    // Prevent duplicate locks for the same month
    const otherLocked = await tx.query<{ id: string }>(
      `SELECT "id" FROM "PayrollRun" WHERE "periodMonth" = $1 AND "status" = 'LOCKED' AND "id" <> $2`,
      [run.periodMonth, runId]
    );
    if (otherLocked.rows[0]) {
      throw new AppError("CONFLICT", `Another payroll run for ${run.periodMonth} is already locked`, 409);
    }

    await tx.query(
      `UPDATE "PayrollRun"
       SET "status" = 'LOCKED'::"PayrollRunStatus",
           "lockedAt" = NOW(),
           "lockedById" = $2,
           "idempotencyKey" = COALESCE($3, "idempotencyKey"),
           "updatedAt" = NOW()
       WHERE "id" = $1`,
      [runId, actor.id, idempotencyKey ?? null]
    );

    const lockedRun = await fetchPayrollRunWithLines(tx, runId);

    await recordAuditEvent(tx, {
      entityType: "PayrollRun",
      entityId: runId,
      action: "LOCK",
      reason: `Locked payroll v${run.version} for ${run.periodMonth}`,
      beforeJson: { status: run.status },
      afterJson: { status: "LOCKED", netTotal: lockedRun.netTotal },
      actorId: actor.id,
      actorName: actor.operatorName,
      ipAddress,
    });

    return lockedRun;
  });
}

export async function reopenPayrollRun(
  runId: string,
  reason: string,
  actor: AuthUser,
  ipAddress?: string | null
): Promise<PayrollRunDTO> {
  return withTransaction(async (tx) => {
    const runRes = await tx.query<{ id: string; periodMonth: string; version: number; status: string }>(
      `SELECT "id", "periodMonth", "version", "status" FROM "PayrollRun" WHERE "id" = $1`,
      [runId]
    );
    const run = runRes.rows[0];
    if (!run) {
      throw new AppError("NOT_FOUND", "Payroll run not found", 404);
    }
    if (run.status !== "LOCKED") {
      throw new AppError("CONFLICT", "Only a LOCKED payroll run can be reopened", 409);
    }

    await tx.query(
      `UPDATE "PayrollRun"
       SET "status" = 'REOPENED'::"PayrollRunStatus",
           "reopenedAt" = NOW(),
           "reopenedById" = $2,
           "reopenReason" = $3,
           "updatedAt" = NOW()
       WHERE "id" = $1`,
      [runId, actor.id, reason]
    );

    const reopenedRun = await fetchPayrollRunWithLines(tx, runId);

    await recordAuditEvent(tx, {
      entityType: "PayrollRun",
      entityId: runId,
      action: "REOPEN",
      reason,
      beforeJson: { status: "LOCKED", version: run.version },
      afterJson: { status: "REOPENED", version: run.version, reopenReason: reason },
      actorId: actor.id,
      actorName: actor.operatorName,
      ipAddress,
    });

    return reopenedRun;
  });
}
