import { getDb, newId, withTransaction } from "../db/client";
import { recordAuditEvent } from "../audit";
import type { AuthUser } from "../auth";
import { AppError } from "../errors";
import {
  addMoney,
  compareMoney,
  computePaymentStatus,
  roundMoney,
  subMoney,
} from "@/lib/money";
import { parseISTDateToUTC } from "@/lib/dates";

export interface SalaryPaymentDTO {
  id: string;
  payrollLineId: string;
  employeeId: string;
  employeeName: string;
  periodMonth: string;
  amount: string;
  paymentDate: string;
  method: "CASH" | "BANK_TRANSFER" | "UPI" | "CHEQUE";
  reference: string | null;
  note: string | null;
  isCorrection: boolean;
  parentPaymentId: string | null;
  correctionReason: string | null;
  actorName: string;
  createdAt: string;
}

export interface ClientInvoiceDTO {
  id: string;
  clientId: string;
  clientName: string;
  siteId: string | null;
  siteName: string | null;
  periodMonth: string;
  invoiceNumber: string;
  totalAmount: string;
  paidAmount: string;
  pendingAmount: string;
  status: "UNPAID" | "PARTIAL" | "PAID";
  dueDate: string | null;
  notes: string | null;
  payments: ClientPaymentDTO[];
}

export interface ClientPaymentDTO {
  id: string;
  clientInvoiceId: string;
  clientId: string;
  clientName: string;
  periodMonth: string;
  amount: string;
  paymentDate: string;
  method: "CASH" | "BANK_TRANSFER" | "UPI" | "CHEQUE";
  reference: string | null;
  note: string | null;
  isCorrection: boolean;
  parentPaymentId: string | null;
  correctionReason: string | null;
  actorName: string;
  createdAt: string;
}

async function recalculatePayrollLinePaid(
  tx: Awaited<ReturnType<typeof getDb>>,
  payrollLineId: string
): Promise<{ netPay: string; paidAmount: string; status: "UNPAID" | "PARTIAL" | "PAID" }> {
  const lineRes = await tx.query<{ netPay: string }>(
    `SELECT "netPay" FROM "PayrollLine" WHERE "id" = $1`,
    [payrollLineId]
  );
  const line = lineRes.rows[0];
  if (!line) {
    throw new AppError("NOT_FOUND", "Payroll line not found", 404);
  }

  const sumRes = await tx.query<{ totalPaid: string }>(
    `SELECT COALESCE(SUM("amount"), 0)::text AS "totalPaid"
     FROM "SalaryPayment" WHERE "payrollLineId" = $1`,
    [payrollLineId]
  );

  const netPay = roundMoney(line.netPay);
  const paidAmount = roundMoney(sumRes.rows[0]?.totalPaid ?? "0");
  if (compareMoney(paidAmount, "0") < 0) {
    throw new AppError("VALIDATION_ERROR", "Total paid amount cannot become negative", 400);
  }
  if (compareMoney(paidAmount, netPay) > 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Total paid (${paidAmount}) cannot exceed net payable (${netPay})`,
      400
    );
  }
  const status = computePaymentStatus(netPay, paidAmount);

  await tx.query(
    `UPDATE "PayrollLine" SET "paidAmount" = $2, "status" = $3::"PaymentStatus", "updatedAt" = NOW() WHERE "id" = $1`,
    [payrollLineId, paidAmount, status]
  );

  return { netPay, paidAmount, status };
}

async function recalculateInvoicePaid(
  tx: Awaited<ReturnType<typeof getDb>>,
  clientInvoiceId: string
): Promise<{ totalAmount: string; paidAmount: string; status: "UNPAID" | "PARTIAL" | "PAID" }> {
  const invRes = await tx.query<{ totalAmount: string }>(
    `SELECT "totalAmount" FROM "ClientInvoice" WHERE "id" = $1`,
    [clientInvoiceId]
  );
  const inv = invRes.rows[0];
  if (!inv) {
    throw new AppError("NOT_FOUND", "Client invoice not found", 404);
  }

  const sumRes = await tx.query<{ totalPaid: string }>(
    `SELECT COALESCE(SUM("amount"), 0)::text AS "totalPaid"
     FROM "ClientPayment" WHERE "clientInvoiceId" = $1`,
    [clientInvoiceId]
  );

  const totalAmount = roundMoney(inv.totalAmount);
  const paidAmount = roundMoney(sumRes.rows[0]?.totalPaid ?? "0");
  if (compareMoney(paidAmount, "0") < 0) {
    throw new AppError("VALIDATION_ERROR", "Total collected amount cannot become negative", 400);
  }
  if (compareMoney(paidAmount, totalAmount) > 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Total collected (${paidAmount}) cannot exceed invoice total (${totalAmount})`,
      400
    );
  }
  const status = computePaymentStatus(totalAmount, paidAmount);

  await tx.query(
    `UPDATE "ClientInvoice" SET "paidAmount" = $2, "status" = $3::"PaymentStatus", "updatedAt" = NOW() WHERE "id" = $1`,
    [clientInvoiceId, paidAmount, status]
  );

  return { totalAmount, paidAmount, status };
}

export async function listSalaryPayables(params: {
  periodMonth?: string;
  status?: string;
  search?: string;
}) {
  const db = await getDb();
  const conditions: string[] = [];
  const values: unknown[] = [];

  if (params.periodMonth) {
    values.push(params.periodMonth);
    conditions.push(`pr."periodMonth" = $${values.length}`);
  }
  if (params.status && params.status !== "ALL") {
    values.push(params.status);
    conditions.push(`pl."status" = $${values.length}::"PaymentStatus"`);
  }
  if (params.search && params.search.trim()) {
    values.push(`%${params.search.trim()}%`);
    conditions.push(`e."name" ILIKE $${values.length}`);
  }

  // Only show lines from the latest run of each period (excluding REOPENED if a newer version exists)
  const whereClause = conditions.length > 0 ? `AND ${conditions.join(" AND ")}` : "";

  const linesRes = await db.query<Record<string, unknown>>(
    `SELECT pl.*, pr."periodMonth", pr."status" AS "runStatus", pr."version",
            e."name" AS "employeeName", e."classification", s."name" AS "siteName"
     FROM "PayrollLine" pl
     JOIN "PayrollRun" pr ON pr."id" = pl."payrollRunId"
     JOIN "Employee" e ON e."id" = pl."employeeId"
     LEFT JOIN "Site" s ON s."id" = pl."siteId"
     WHERE pr."version" = (
       SELECT MAX(pr2."version") FROM "PayrollRun" pr2 WHERE pr2."periodMonth" = pr."periodMonth"
     )
     ${whereClause}
     ORDER BY pr."periodMonth" DESC, e."name" ASC`,
    values
  );

  const lineIds = linesRes.rows.map((r) => String(r.id));
  const paymentsByLine = new Map<string, SalaryPaymentDTO[]>();

  if (lineIds.length > 0) {
    const payRes = await db.query<Record<string, unknown>>(
      `SELECT sp.*, e."name" AS "employeeName", u."operatorName" AS "actorName"
       FROM "SalaryPayment" sp
       JOIN "Employee" e ON e."id" = sp."employeeId"
       JOIN "User" u ON u."id" = sp."actorId"
       WHERE sp."payrollLineId" = ANY($1::text[])
       ORDER BY sp."paymentDate" DESC, sp."createdAt" DESC`,
      [lineIds]
    );
    for (const p of payRes.rows) {
      const lid = String(p.payrollLineId);
      const list = paymentsByLine.get(lid) ?? [];
      list.push({
        id: String(p.id),
        payrollLineId: lid,
        employeeId: String(p.employeeId),
        employeeName: String(p.employeeName),
        periodMonth: String(p.periodMonth),
        amount: roundMoney(String(p.amount)),
        paymentDate: new Date(String(p.paymentDate)).toISOString().slice(0, 10),
        method: p.method as SalaryPaymentDTO["method"],
        reference: p.reference ? String(p.reference) : null,
        note: p.note ? String(p.note) : null,
        isCorrection: Boolean(p.isCorrection),
        parentPaymentId: p.parentPaymentId ? String(p.parentPaymentId) : null,
        correctionReason: p.correctionReason ? String(p.correctionReason) : null,
        actorName: String(p.actorName),
        createdAt: new Date(String(p.createdAt)).toISOString(),
      });
      paymentsByLine.set(lid, list);
    }
  }

  return linesRes.rows.map((l) => {
    const netPay = roundMoney(String(l.netPay));
    const paidAmount = roundMoney(String(l.paidAmount));
    const pending = subMoney(netPay, paidAmount);
    return {
      id: String(l.id),
      payrollRunId: String(l.payrollRunId),
      runStatus: String(l.runStatus),
      periodMonth: String(l.periodMonth),
      employeeId: String(l.employeeId),
      employeeName: String(l.employeeName),
      classification: String(l.classification),
      siteName: l.siteName ? String(l.siteName) : null,
      netPay,
      paidAmount,
      pendingAmount: compareMoney(pending, "0") < 0 ? "0.00" : pending,
      status: String(l.status) as "UNPAID" | "PARTIAL" | "PAID",
      payments: paymentsByLine.get(String(l.id)) ?? [],
    };
  });
}

export async function recordSalaryPayment(
  payrollLineId: string,
  input: {
    amount: string;
    paymentDate: string;
    method: "CASH" | "BANK_TRANSFER" | "UPI" | "CHEQUE";
    reference?: string | null;
    note?: string | null;
    isCorrection?: boolean;
    parentPaymentId?: string | null;
    correctionReason?: string | null;
    idempotencyKey?: string | null;
  },
  actor: AuthUser,
  ipAddress?: string | null
) {
  return withTransaction(async (tx) => {
    if (input.idempotencyKey) {
      const existing = await tx.query<{ id: string }>(
        `SELECT "id" FROM "SalaryPayment" WHERE "idempotencyKey" = $1`,
        [input.idempotencyKey]
      );
      if (existing.rows[0]) {
        const current = await recalculatePayrollLinePaid(tx, payrollLineId);
        return { id: existing.rows[0].id, ...current, idempotentReplay: true };
      }
    }

    const lineRes = await tx.query<{
      id: string;
      employeeId: string;
      periodMonth: string;
      netPay: string;
      paidAmount: string;
    }>(
      `SELECT pl."id", pl."employeeId", pr."periodMonth", pl."netPay", pl."paidAmount"
       FROM "PayrollLine" pl
       JOIN "PayrollRun" pr ON pr."id" = pl."payrollRunId"
       WHERE pl."id" = $1`,
      [payrollLineId]
    );
    const line = lineRes.rows[0];
    if (!line) {
      throw new AppError("NOT_FOUND", "Payroll line not found", 404);
    }

    const amount = roundMoney(input.amount);
    if (!input.isCorrection && compareMoney(amount, "0") <= 0) {
      throw new AppError("VALIDATION_ERROR", "Payment amount must be positive", 400);
    }
    const projected = addMoney(line.paidAmount, amount);
    if (compareMoney(projected, "0") < 0) {
      throw new AppError("VALIDATION_ERROR", "Correction exceeds recorded paid amount", 400);
    }
    if (compareMoney(projected, line.netPay) > 0) {
      throw new AppError(
        "VALIDATION_ERROR",
        `Payment exceeds remaining balance (${subMoney(line.netPay, line.paidAmount)})`,
        400
      );
    }

    const id = newId();
    await tx.query(
      `INSERT INTO "SalaryPayment" (
        "id", "payrollLineId", "employeeId", "periodMonth", "amount", "paymentDate",
        "method", "reference", "note", "isCorrection", "parentPaymentId",
        "correctionReason", "actorId", "idempotencyKey", "createdAt", "updatedAt"
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7::"PaymentMethod", $8, $9, $10, $11,
        $12, $13, $14, NOW(), NOW()
      )`,
      [
        id,
        payrollLineId,
        line.employeeId,
        line.periodMonth,
        amount,
        parseISTDateToUTC(input.paymentDate).toISOString(),
        input.method,
        input.reference ?? null,
        input.note ?? null,
        Boolean(input.isCorrection),
        input.parentPaymentId ?? null,
        input.correctionReason ?? null,
        actor.id,
        input.idempotencyKey ?? null,
      ]
    );

    const updated = await recalculatePayrollLinePaid(tx, payrollLineId);

    await recordAuditEvent(tx, {
      entityType: "SalaryPayment",
      entityId: id,
      action: input.isCorrection ? "CORRECTION" : "CREATE",
      reason: input.correctionReason ?? input.note ?? "Salary payment recorded",
      afterJson: {
        payrollLineId,
        employeeId: line.employeeId,
        amount,
        paymentDate: input.paymentDate,
        method: input.method,
        newStatus: updated.status,
      },
      actorId: actor.id,
      actorName: actor.operatorName,
      ipAddress,
    });

    return { id, ...updated, idempotentReplay: false };
  });
}

export async function updateSalaryPayment(
  paymentId: string,
  input: {
    amount?: string;
    paymentDate?: string;
    method?: "CASH" | "BANK_TRANSFER" | "UPI" | "CHEQUE";
    reference?: string | null;
    note?: string | null;
    reason: string;
  },
  actor: AuthUser,
  ipAddress?: string | null
) {
  return withTransaction(async (tx) => {
    const beforeRes = await tx.query<Record<string, unknown>>(
      `SELECT * FROM "SalaryPayment" WHERE "id" = $1`,
      [paymentId]
    );
    const before = beforeRes.rows[0];
    if (!before) {
      throw new AppError("NOT_FOUND", "Salary payment not found", 404);
    }

    await tx.query(
      `UPDATE "SalaryPayment"
       SET "amount" = $2,
           "paymentDate" = $3,
           "method" = $4::"PaymentMethod",
           "reference" = $5,
           "note" = $6,
           "updatedAt" = NOW()
       WHERE "id" = $1`,
      [
        paymentId,
        input.amount !== undefined ? roundMoney(input.amount) : roundMoney(String(before.amount)),
        input.paymentDate
          ? parseISTDateToUTC(input.paymentDate).toISOString()
          : new Date(String(before.paymentDate)).toISOString(),
        input.method ?? before.method,
        input.reference !== undefined ? input.reference : before.reference,
        input.note !== undefined ? input.note : before.note,
      ]
    );

    const updated = await recalculatePayrollLinePaid(tx, String(before.payrollLineId));

    await recordAuditEvent(tx, {
      entityType: "SalaryPayment",
      entityId: paymentId,
      action: "UPDATE",
      reason: input.reason,
      beforeJson: before,
      afterJson: { ...input, ...updated },
      actorId: actor.id,
      actorName: actor.operatorName,
      ipAddress,
    });

    return { id: paymentId, ...updated };
  });
}

export async function deleteSalaryPayment(
  paymentId: string,
  reason: string,
  actor: AuthUser,
  ipAddress?: string | null
) {
  return withTransaction(async (tx) => {
    const beforeRes = await tx.query<Record<string, unknown>>(
      `SELECT * FROM "SalaryPayment" WHERE "id" = $1`,
      [paymentId]
    );
    const before = beforeRes.rows[0];
    if (!before) {
      throw new AppError("NOT_FOUND", "Salary payment not found", 404);
    }

    await tx.query(`DELETE FROM "SalaryPayment" WHERE "id" = $1`, [paymentId]);
    const updated = await recalculatePayrollLinePaid(tx, String(before.payrollLineId));

    await recordAuditEvent(tx, {
      entityType: "SalaryPayment",
      entityId: paymentId,
      action: "DELETE",
      reason,
      beforeJson: before,
      afterJson: updated,
      actorId: actor.id,
      actorName: actor.operatorName,
      ipAddress,
    });

    return { deleted: true, ...updated };
  });
}

export async function listClientInvoices(params: {
  periodMonth?: string;
  status?: string;
  clientId?: string;
  search?: string;
}): Promise<ClientInvoiceDTO[]> {
  const db = await getDb();
  const conditions: string[] = [];
  const values: unknown[] = [];

  if (params.periodMonth) {
    values.push(params.periodMonth);
    conditions.push(`ci."periodMonth" = $${values.length}`);
  }
  if (params.status && params.status !== "ALL") {
    values.push(params.status);
    conditions.push(`ci."status" = $${values.length}::"PaymentStatus"`);
  }
  if (params.clientId) {
    values.push(params.clientId);
    conditions.push(`ci."clientId" = $${values.length}`);
  }
  if (params.search && params.search.trim()) {
    values.push(`%${params.search.trim()}%`);
    const idx = values.length;
    conditions.push(`(c."name" ILIKE $${idx} OR ci."invoiceNumber" ILIKE $${idx})`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const invRes = await db.query<Record<string, unknown>>(
    `SELECT ci.*, c."name" AS "clientName", s."name" AS "siteName"
     FROM "ClientInvoice" ci
     JOIN "Client" c ON c."id" = ci."clientId"
     LEFT JOIN "Site" s ON s."id" = ci."siteId"
     ${whereClause}
     ORDER BY ci."periodMonth" DESC, c."name" ASC`,
    values
  );

  const invoiceIds = invRes.rows.map((r) => String(r.id));
  const paymentsByInv = new Map<string, ClientPaymentDTO[]>();

  if (invoiceIds.length > 0) {
    const payRes = await db.query<Record<string, unknown>>(
      `SELECT cp.*, c."name" AS "clientName", u."operatorName" AS "actorName"
       FROM "ClientPayment" cp
       JOIN "Client" c ON c."id" = cp."clientId"
       JOIN "User" u ON u."id" = cp."actorId"
       WHERE cp."clientInvoiceId" = ANY($1::text[])
       ORDER BY cp."paymentDate" DESC, cp."createdAt" DESC`,
      [invoiceIds]
    );
    for (const p of payRes.rows) {
      const iid = String(p.clientInvoiceId);
      const list = paymentsByInv.get(iid) ?? [];
      list.push({
        id: String(p.id),
        clientInvoiceId: iid,
        clientId: String(p.clientId),
        clientName: String(p.clientName),
        periodMonth: String(p.periodMonth),
        amount: roundMoney(String(p.amount)),
        paymentDate: new Date(String(p.paymentDate)).toISOString().slice(0, 10),
        method: p.method as ClientPaymentDTO["method"],
        reference: p.reference ? String(p.reference) : null,
        note: p.note ? String(p.note) : null,
        isCorrection: Boolean(p.isCorrection),
        parentPaymentId: p.parentPaymentId ? String(p.parentPaymentId) : null,
        correctionReason: p.correctionReason ? String(p.correctionReason) : null,
        actorName: String(p.actorName),
        createdAt: new Date(String(p.createdAt)).toISOString(),
      });
      paymentsByInv.set(iid, list);
    }
  }

  return invRes.rows.map((inv) => {
    const totalAmount = roundMoney(String(inv.totalAmount));
    const paidAmount = roundMoney(String(inv.paidAmount));
    const pending = subMoney(totalAmount, paidAmount);
    return {
      id: String(inv.id),
      clientId: String(inv.clientId),
      clientName: String(inv.clientName),
      siteId: inv.siteId ? String(inv.siteId) : null,
      siteName: inv.siteName ? String(inv.siteName) : null,
      periodMonth: String(inv.periodMonth),
      invoiceNumber: String(inv.invoiceNumber),
      totalAmount,
      paidAmount,
      pendingAmount: compareMoney(pending, "0") < 0 ? "0.00" : pending,
      status: String(inv.status) as "UNPAID" | "PARTIAL" | "PAID",
      dueDate: inv.dueDate ? new Date(String(inv.dueDate)).toISOString().slice(0, 10) : null,
      notes: inv.notes ? String(inv.notes) : null,
      payments: paymentsByInv.get(String(inv.id)) ?? [],
    };
  });
}

export async function createClientInvoice(
  input: {
    clientId: string;
    siteId?: string | null;
    periodMonth: string;
    invoiceNumber?: string;
    totalAmount: string;
    dueDate?: string | null;
    notes?: string | null;
  },
  actor: AuthUser,
  ipAddress?: string | null
) {
  return withTransaction(async (tx) => {
    const clientRes = await tx.query<{ id: string }>(
      `SELECT "id" FROM "Client" WHERE "id" = $1 AND "deletedAt" IS NULL`,
      [input.clientId]
    );
    if (!clientRes.rows[0]) {
      throw new AppError("VALIDATION_ERROR", "Client not found", 400);
    }

    const id = newId();
    const invoiceNumber =
      input.invoiceNumber?.trim() ||
      `INV-${input.periodMonth.replace("-", "")}-${id.slice(0, 6).toUpperCase()}`;

    await tx.query(
      `INSERT INTO "ClientInvoice" (
        "id", "clientId", "siteId", "periodMonth", "invoiceNumber",
        "totalAmount", "paidAmount", "status", "dueDate", "notes", "actorId", "createdAt", "updatedAt"
      ) VALUES ($1, $2, $3, $4, $5, $6, '0.00', 'UNPAID'::"PaymentStatus", $7, $8, $9, NOW(), NOW())`,
      [
        id,
        input.clientId,
        input.siteId ?? null,
        input.periodMonth,
        invoiceNumber,
        roundMoney(input.totalAmount),
        input.dueDate ? parseISTDateToUTC(input.dueDate).toISOString() : null,
        input.notes ?? null,
        actor.id,
      ]
    );

    await recordAuditEvent(tx, {
      entityType: "ClientInvoice",
      entityId: id,
      action: "CREATE",
      afterJson: { clientId: input.clientId, periodMonth: input.periodMonth, invoiceNumber, totalAmount: input.totalAmount },
      actorId: actor.id,
      actorName: actor.operatorName,
      ipAddress,
    });

    return { id, invoiceNumber };
  });
}

export async function updateClientInvoice(
  invoiceId: string,
  input: {
    clientId?: string;
    siteId?: string | null;
    periodMonth?: string;
    invoiceNumber?: string;
    totalAmount?: string;
    dueDate?: string | null;
    notes?: string | null;
    reason: string;
  },
  actor: AuthUser,
  ipAddress?: string | null
) {
  return withTransaction(async (tx) => {
    const beforeRes = await tx.query<Record<string, unknown>>(
      `SELECT * FROM "ClientInvoice" WHERE "id" = $1`,
      [invoiceId]
    );
    const before = beforeRes.rows[0];
    if (!before) throw new AppError("NOT_FOUND", "Client invoice not found", 404);

    const paidAmount = roundMoney(String(before.paidAmount));
    const totalAmount = input.totalAmount !== undefined
      ? roundMoney(input.totalAmount)
      : roundMoney(String(before.totalAmount));
    if (compareMoney(totalAmount, paidAmount) < 0) {
      throw new AppError(
        "VALIDATION_ERROR",
        `Invoice total cannot be less than collected amount (${paidAmount})`,
        400
      );
    }

    const clientId = input.clientId ?? String(before.clientId);
    const clientCheck = await tx.query<{ id: string }>(
      `SELECT "id" FROM "Client" WHERE "id" = $1 AND "deletedAt" IS NULL`,
      [clientId]
    );
    if (!clientCheck.rows[0]) throw new AppError("VALIDATION_ERROR", "Client not found", 400);

    const invoiceNumber = input.invoiceNumber?.trim() || String(before.invoiceNumber);
    const duplicate = await tx.query<{ id: string }>(
      `SELECT "id" FROM "ClientInvoice" WHERE "invoiceNumber" = $1 AND "id" <> $2`,
      [invoiceNumber, invoiceId]
    );
    if (duplicate.rows[0]) {
      throw new AppError("VALIDATION_ERROR", "Invoice number is already in use", 400);
    }

    await tx.query(
      `UPDATE "ClientInvoice"
       SET "clientId" = $2,
           "siteId" = $3,
           "periodMonth" = $4,
           "invoiceNumber" = $5,
           "totalAmount" = $6,
           "dueDate" = $7,
           "notes" = $8,
           "updatedAt" = NOW()
       WHERE "id" = $1`,
      [
        invoiceId,
        clientId,
        input.siteId !== undefined ? input.siteId : before.siteId,
        input.periodMonth ?? String(before.periodMonth),
        invoiceNumber,
        totalAmount,
        input.dueDate !== undefined
          ? input.dueDate
            ? parseISTDateToUTC(input.dueDate).toISOString()
            : null
          : before.dueDate,
        input.notes !== undefined ? input.notes : before.notes,
      ]
    );

    await recordAuditEvent(tx, {
      entityType: "ClientInvoice",
      entityId: invoiceId,
      action: "UPDATE",
      reason: input.reason,
      beforeJson: before,
      afterJson: { ...input, totalAmount, invoiceNumber },
      actorId: actor.id,
      actorName: actor.operatorName,
      ipAddress,
    });

    return { id: invoiceId, invoiceNumber };
  });
}

export async function deleteClientInvoice(
  invoiceId: string,
  reason: string,
  actor: AuthUser,
  ipAddress?: string | null
) {
  return withTransaction(async (tx) => {
    const invoiceRes = await tx.query<Record<string, unknown>>(
      `SELECT * FROM "ClientInvoice" WHERE "id" = $1`,
      [invoiceId]
    );
    const invoice = invoiceRes.rows[0];
    if (!invoice) throw new AppError("NOT_FOUND", "Client invoice not found", 404);

    const paymentRes = await tx.query<{ count: string }>(
      `SELECT COUNT(*)::text AS "count" FROM "ClientPayment" WHERE "clientInvoiceId" = $1`,
      [invoiceId]
    );
    if (Number(paymentRes.rows[0]?.count ?? 0) > 0) {
      throw new AppError(
        "CONFLICT",
        "This invoice has collection history. Delete its collections first, then delete the invoice.",
        409
      );
    }

    await tx.query(`DELETE FROM "ClientInvoice" WHERE "id" = $1`, [invoiceId]);
    await recordAuditEvent(tx, {
      entityType: "ClientInvoice",
      entityId: invoiceId,
      action: "DELETE",
      reason,
      beforeJson: invoice,
      actorId: actor.id,
      actorName: actor.operatorName,
      ipAddress,
    });
    return { deleted: true };
  });
}

export async function recordClientPayment(
  clientInvoiceId: string,
  input: {
    amount: string;
    paymentDate: string;
    method: "CASH" | "BANK_TRANSFER" | "UPI" | "CHEQUE";
    reference?: string | null;
    note?: string | null;
    isCorrection?: boolean;
    parentPaymentId?: string | null;
    correctionReason?: string | null;
    idempotencyKey?: string | null;
  },
  actor: AuthUser,
  ipAddress?: string | null
) {
  return withTransaction(async (tx) => {
    if (input.idempotencyKey) {
      const existing = await tx.query<{ id: string }>(
        `SELECT "id" FROM "ClientPayment" WHERE "idempotencyKey" = $1`,
        [input.idempotencyKey]
      );
      if (existing.rows[0]) {
        const current = await recalculateInvoicePaid(tx, clientInvoiceId);
        return { id: existing.rows[0].id, ...current, idempotentReplay: true };
      }
    }

    const invRes = await tx.query<{
      id: string;
      clientId: string;
      periodMonth: string;
      totalAmount: string;
      paidAmount: string;
    }>(
      `SELECT "id", "clientId", "periodMonth", "totalAmount", "paidAmount"
       FROM "ClientInvoice" WHERE "id" = $1`,
      [clientInvoiceId]
    );
    const inv = invRes.rows[0];
    if (!inv) {
      throw new AppError("NOT_FOUND", "Client invoice not found", 404);
    }

    const amount = roundMoney(input.amount);
    if (!input.isCorrection && compareMoney(amount, "0") <= 0) {
      throw new AppError("VALIDATION_ERROR", "Payment amount must be positive", 400);
    }
    const projected = addMoney(inv.paidAmount, amount);
    if (compareMoney(projected, "0") < 0) {
      throw new AppError("VALIDATION_ERROR", "Correction exceeds collected amount", 400);
    }
    if (compareMoney(projected, inv.totalAmount) > 0) {
      throw new AppError(
        "VALIDATION_ERROR",
        `Collection exceeds remaining balance (${subMoney(inv.totalAmount, inv.paidAmount)})`,
        400
      );
    }

    const id = newId();
    await tx.query(
      `INSERT INTO "ClientPayment" (
        "id", "clientInvoiceId", "clientId", "periodMonth", "amount", "paymentDate",
        "method", "reference", "note", "isCorrection", "parentPaymentId",
        "correctionReason", "actorId", "idempotencyKey", "createdAt", "updatedAt"
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7::"PaymentMethod", $8, $9, $10, $11,
        $12, $13, $14, NOW(), NOW()
      )`,
      [
        id,
        clientInvoiceId,
        inv.clientId,
        inv.periodMonth,
        amount,
        parseISTDateToUTC(input.paymentDate).toISOString(),
        input.method,
        input.reference ?? null,
        input.note ?? null,
        Boolean(input.isCorrection),
        input.parentPaymentId ?? null,
        input.correctionReason ?? null,
        actor.id,
        input.idempotencyKey ?? null,
      ]
    );

    const updated = await recalculateInvoicePaid(tx, clientInvoiceId);

    await recordAuditEvent(tx, {
      entityType: "ClientPayment",
      entityId: id,
      action: input.isCorrection ? "CORRECTION" : "CREATE",
      reason: input.correctionReason ?? input.note ?? "Client collection recorded",
      afterJson: {
        clientInvoiceId,
        clientId: inv.clientId,
        amount,
        paymentDate: input.paymentDate,
        method: input.method,
        newStatus: updated.status,
      },
      actorId: actor.id,
      actorName: actor.operatorName,
      ipAddress,
    });

    return { id, ...updated, idempotentReplay: false };
  });
}

export async function updateClientPayment(
  paymentId: string,
  input: {
    amount?: string;
    paymentDate?: string;
    method?: "CASH" | "BANK_TRANSFER" | "UPI" | "CHEQUE";
    reference?: string | null;
    note?: string | null;
    reason: string;
  },
  actor: AuthUser,
  ipAddress?: string | null
) {
  return withTransaction(async (tx) => {
    const beforeRes = await tx.query<Record<string, unknown>>(
      `SELECT * FROM "ClientPayment" WHERE "id" = $1`,
      [paymentId]
    );
    const before = beforeRes.rows[0];
    if (!before) {
      throw new AppError("NOT_FOUND", "Client payment not found", 404);
    }

    await tx.query(
      `UPDATE "ClientPayment"
       SET "amount" = $2,
           "paymentDate" = $3,
           "method" = $4::"PaymentMethod",
           "reference" = $5,
           "note" = $6,
           "updatedAt" = NOW()
       WHERE "id" = $1`,
      [
        paymentId,
        input.amount !== undefined ? roundMoney(input.amount) : roundMoney(String(before.amount)),
        input.paymentDate
          ? parseISTDateToUTC(input.paymentDate).toISOString()
          : new Date(String(before.paymentDate)).toISOString(),
        input.method ?? before.method,
        input.reference !== undefined ? input.reference : before.reference,
        input.note !== undefined ? input.note : before.note,
      ]
    );

    const updated = await recalculateInvoicePaid(tx, String(before.clientInvoiceId));

    await recordAuditEvent(tx, {
      entityType: "ClientPayment",
      entityId: paymentId,
      action: "UPDATE",
      reason: input.reason,
      beforeJson: before,
      afterJson: { ...input, ...updated },
      actorId: actor.id,
      actorName: actor.operatorName,
      ipAddress,
    });

    return { id: paymentId, ...updated };
  });
}

export async function deleteClientPayment(
  paymentId: string,
  reason: string,
  actor: AuthUser,
  ipAddress?: string | null
) {
  return withTransaction(async (tx) => {
    const beforeRes = await tx.query<Record<string, unknown>>(
      `SELECT * FROM "ClientPayment" WHERE "id" = $1`,
      [paymentId]
    );
    const before = beforeRes.rows[0];
    if (!before) {
      throw new AppError("NOT_FOUND", "Client payment not found", 404);
    }

    await tx.query(`DELETE FROM "ClientPayment" WHERE "id" = $1`, [paymentId]);
    const updated = await recalculateInvoicePaid(tx, String(before.clientInvoiceId));

    await recordAuditEvent(tx, {
      entityType: "ClientPayment",
      entityId: paymentId,
      action: "DELETE",
      reason,
      beforeJson: before,
      afterJson: updated,
      actorId: actor.id,
      actorName: actor.operatorName,
      ipAddress,
    });

    return { deleted: true, ...updated };
  });
}
