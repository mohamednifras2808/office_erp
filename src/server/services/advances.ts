import { getDb, newId, withTransaction } from "../db/client";
import { recordAuditEvent } from "../audit";
import type { AuthUser } from "../auth";
import { AppError } from "../errors";
import { roundMoney, compareMoney } from "@/lib/money";

export interface AdvanceDTO {
  id: string;
  employeeId: string;
  employeeName: string;
  type: "ADVANCE" | "LOAN" | "UNIFORM_RECOVERY" | "DEDUCTION";
  amount: string;
  remaining: string;
  monthlyEmi: string;
  effectiveDate: string;
  status: "ACTIVE" | "SETTLED" | "CANCELLED";
  reason: string;
  notes: string | null;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export async function listAdvances(params: {
  employeeId?: string;
  status?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}): Promise<{ items: AdvanceDTO[]; total: number; page: number; pageSize: number }> {
  const db = await getDb();
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 25));
  const offset = (page - 1) * pageSize;

  const conditions: string[] = [];
  const values: unknown[] = [];

  if (params.employeeId) {
    values.push(params.employeeId);
    conditions.push(`a."employeeId" = $${values.length}`);
  }
  if (params.status && params.status !== "ALL") {
    values.push(params.status);
    conditions.push(`a."status" = $${values.length}::"AdvanceStatus"`);
  }
  if (params.search && params.search.trim()) {
    values.push(`%${params.search.trim()}%`);
    const idx = values.length;
    conditions.push(`(e."name" ILIKE $${idx} OR a."reason" ILIKE $${idx})`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const countRes = await db.query<{ count: string }>(
    `SELECT COUNT(*)::text AS "count"
     FROM "Advance" a JOIN "Employee" e ON e."id" = a."employeeId" ${whereClause}`,
    values
  );
  const total = Number(countRes.rows[0]?.count ?? 0);

  const listValues = [...values, pageSize, offset];
  const res = await db.query<AdvanceDTO & Record<string, unknown>>(
    `SELECT a."id", a."employeeId", e."name" AS "employeeName", a."type",
            a."amount", a."remaining", a."monthlyEmi", a."effectiveDate",
            a."status", a."reason", a."notes", a."isDemo", a."createdAt", a."updatedAt"
     FROM "Advance" a
     JOIN "Employee" e ON e."id" = a."employeeId"
     ${whereClause}
     ORDER BY a."effectiveDate" DESC, a."createdAt" DESC
     LIMIT $${listValues.length - 1} OFFSET $${listValues.length}`,
    listValues
  );

  return {
    items: res.rows.map((r) => ({
      ...r,
      amount: roundMoney(r.amount),
      remaining: roundMoney(r.remaining),
      monthlyEmi: roundMoney(r.monthlyEmi),
      effectiveDate: new Date(r.effectiveDate).toISOString().slice(0, 10),
      createdAt: new Date(r.createdAt).toISOString(),
      updatedAt: new Date(r.updatedAt).toISOString(),
    })),
    total,
    page,
    pageSize,
  };
}

export async function createAdvance(
  input: {
    employeeId: string;
    type: "ADVANCE" | "LOAN" | "UNIFORM_RECOVERY" | "DEDUCTION";
    amount: string;
    monthlyEmi: string;
    effectiveDate: string;
    reason: string;
    notes?: string | null;
  },
  actor: AuthUser,
  ipAddress?: string | null
): Promise<AdvanceDTO> {
  return withTransaction(async (tx) => {
    const empCheck = await tx.query<{ id: string; name: string }>(
      `SELECT "id", "name" FROM "Employee" WHERE "id" = $1 AND "deletedAt" IS NULL`,
      [input.employeeId]
    );
    if (!empCheck.rows[0]) {
      throw new AppError("VALIDATION_ERROR", "Employee not found", 400, {
        employeeId: ["Selected employee does not exist"],
      });
    }

    const id = newId();
    const amount = roundMoney(input.amount);
    const monthlyEmi = roundMoney(input.monthlyEmi);

    await tx.query(
      `INSERT INTO "Advance" (
        "id", "employeeId", "type", "amount", "remaining", "monthlyEmi",
        "effectiveDate", "status", "reason", "notes", "actorId", "createdAt", "updatedAt"
      ) VALUES (
        $1, $2, $3::"AdvanceType", $4, $4, $5, $6, 'ACTIVE'::"AdvanceStatus", $7, $8, $9, NOW(), NOW()
      )`,
      [
        id,
        input.employeeId,
        input.type,
        amount,
        monthlyEmi,
        new Date(`${input.effectiveDate}T00:00:00+05:30`).toISOString(),
        input.reason,
        input.notes ?? null,
        actor.id,
      ]
    );

    const res = await tx.query<AdvanceDTO & Record<string, unknown>>(
      `SELECT a.*, e."name" AS "employeeName"
       FROM "Advance" a JOIN "Employee" e ON e."id" = a."employeeId"
       WHERE a."id" = $1`,
      [id]
    );
    const created = res.rows[0]!;

    await recordAuditEvent(tx, {
      entityType: "Advance",
      entityId: id,
      action: "CREATE",
      reason: input.reason,
      afterJson: created,
      actorId: actor.id,
      actorName: actor.operatorName,
      ipAddress,
    });

    return {
      ...created,
      amount: roundMoney(created.amount),
      remaining: roundMoney(created.remaining),
      monthlyEmi: roundMoney(created.monthlyEmi),
      effectiveDate: new Date(created.effectiveDate).toISOString().slice(0, 10),
      createdAt: new Date(created.createdAt).toISOString(),
      updatedAt: new Date(created.updatedAt).toISOString(),
    };
  });
}

export async function updateAdvance(
  id: string,
  input: {
    type?: "ADVANCE" | "LOAN" | "UNIFORM_RECOVERY" | "DEDUCTION";
    amount?: string;
    remaining?: string;
    monthlyEmi?: string;
    effectiveDate?: string;
    status?: "ACTIVE" | "SETTLED" | "CANCELLED";
    notes?: string | null;
    reason: string;
  },
  actor: AuthUser,
  ipAddress?: string | null
): Promise<AdvanceDTO> {
  return withTransaction(async (tx) => {
    const beforeRes = await tx.query<AdvanceDTO & Record<string, unknown>>(
      `SELECT a.*, e."name" AS "employeeName"
       FROM "Advance" a JOIN "Employee" e ON e."id" = a."employeeId"
       WHERE a."id" = $1`,
      [id]
    );
    const before = beforeRes.rows[0];
    if (!before) {
      throw new AppError("NOT_FOUND", "Advance record not found", 404);
    }

    const nextAmount = input.amount !== undefined ? roundMoney(input.amount) : roundMoney(before.amount);
    let nextRemaining =
      input.remaining !== undefined ? roundMoney(input.remaining) : roundMoney(before.remaining);

    if (compareMoney(nextRemaining, nextAmount) > 0) {
      throw new AppError("VALIDATION_ERROR", "Remaining balance cannot exceed original amount", 400);
    }

    let nextStatus = input.status ?? before.status;
    if (nextStatus === "SETTLED") {
      nextRemaining = "0.00";
    } else if (compareMoney(nextRemaining, "0.00") === 0 && nextStatus === "ACTIVE") {
      nextStatus = "SETTLED";
    }

    await tx.query(
      `UPDATE "Advance"
       SET "type" = $2::"AdvanceType",
           "amount" = $3,
           "remaining" = $4,
           "monthlyEmi" = $5,
           "effectiveDate" = $6,
           "status" = $7::"AdvanceStatus",
           "notes" = $8,
           "updatedAt" = NOW()
       WHERE "id" = $1`,
      [
        id,
        input.type ?? before.type,
        nextAmount,
        nextRemaining,
        input.monthlyEmi !== undefined ? roundMoney(input.monthlyEmi) : roundMoney(before.monthlyEmi),
        input.effectiveDate
          ? new Date(`${input.effectiveDate}T00:00:00+05:30`).toISOString()
          : new Date(before.effectiveDate).toISOString(),
        nextStatus,
        input.notes !== undefined ? input.notes : before.notes,
      ]
    );

    const afterRes = await tx.query<AdvanceDTO & Record<string, unknown>>(
      `SELECT a.*, e."name" AS "employeeName"
       FROM "Advance" a JOIN "Employee" e ON e."id" = a."employeeId"
       WHERE a."id" = $1`,
      [id]
    );
    const after = afterRes.rows[0]!;

    await recordAuditEvent(tx, {
      entityType: "Advance",
      entityId: id,
      action: "UPDATE",
      reason: input.reason,
      beforeJson: before,
      afterJson: after,
      actorId: actor.id,
      actorName: actor.operatorName,
      ipAddress,
    });

    return {
      ...after,
      amount: roundMoney(after.amount),
      remaining: roundMoney(after.remaining),
      monthlyEmi: roundMoney(after.monthlyEmi),
      effectiveDate: new Date(after.effectiveDate).toISOString().slice(0, 10),
      createdAt: new Date(after.createdAt).toISOString(),
      updatedAt: new Date(after.updatedAt).toISOString(),
    };
  });
}

export async function deleteAdvance(
  id: string,
  reason: string,
  actor: AuthUser,
  ipAddress?: string | null
) {
  return withTransaction(async (tx) => {
    const beforeRes = await tx.query<Record<string, unknown>>(
      `SELECT a.*, e."name" AS "employeeName"
       FROM "Advance" a JOIN "Employee" e ON e."id" = a."employeeId"
       WHERE a."id" = $1`,
      [id]
    );
    const before = beforeRes.rows[0];
    if (!before) throw new AppError("NOT_FOUND", "Advance record not found", 404);

    await tx.query(`DELETE FROM "Advance" WHERE "id" = $1`, [id]);
    await recordAuditEvent(tx, {
      entityType: "Advance",
      entityId: id,
      action: "DELETE",
      reason,
      beforeJson: before,
      actorId: actor.id,
      actorName: actor.operatorName,
      ipAddress,
    });
    return { deleted: true };
  });
}
