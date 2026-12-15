import { getDb, newId, withTransaction } from "../db/client";
import { recordAuditEvent } from "../audit";
import { canViewSensitive, type AuthUser } from "../auth";
import { AppError } from "../errors";
import { maskAadhaar, maskBankAccount } from "@/lib/validation";
import { roundMoney } from "@/lib/money";

export interface EmployeeDTO {
  id: string;
  employeeCode: string;
  name: string;
  phone: string;
  aadhaar: string;
  pan: string | null;
  classification: "GUARD" | "SUPERVISOR";
  status: "ACTIVE" | "INACTIVE" | "TERMINATED";
  siteId: string | null;
  siteName: string | null;
  salaryMode: "MONTHLY" | "DAILY";
  baseSalary: string;
  dailyRate: string;
  bankAccount: string | null;
  ifsc: string | null;
  joiningDate: string | null;
  terminationDate: string | null;
  terminationNote: string | null;
  notes: string | null;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

interface RawEmployeeRow extends Record<string, unknown> {
  id: string;
  employeeCode: string;
  name: string;
  phone: string;
  aadhaar: string;
  pan: string | null;
  classification: "GUARD" | "SUPERVISOR";
  status: "ACTIVE" | "INACTIVE" | "TERMINATED";
  siteId: string | null;
  siteName: string | null;
  salaryMode: "MONTHLY" | "DAILY";
  baseSalary: string;
  dailyRate: string;
  bankAccount: string | null;
  ifsc: string | null;
  joiningDate: string | Date | null;
  terminationDate: string | Date | null;
  terminationNote: string | null;
  notes: string | null;
  isDemo: boolean;
  createdAt: string | Date;
  updatedAt: string | Date;
}

function toEmployeeDTO(row: RawEmployeeRow, unmasked: boolean): EmployeeDTO {
  return {
    id: row.id,
    employeeCode: row.employeeCode,
    name: row.name,
    phone: row.phone,
    aadhaar: maskAadhaar(row.aadhaar, unmasked),
    pan: row.pan ?? null,
    classification: row.classification,
    status: row.status,
    siteId: row.siteId ?? null,
    siteName: row.siteName ?? null,
    salaryMode: row.salaryMode,
    baseSalary: roundMoney(row.baseSalary ?? "0"),
    dailyRate: roundMoney(row.dailyRate ?? "0"),
    bankAccount: maskBankAccount(row.bankAccount, unmasked),
    ifsc: row.ifsc ?? null,
    joiningDate: row.joiningDate ? new Date(row.joiningDate).toISOString().slice(0, 10) : null,
    terminationDate: row.terminationDate ? new Date(row.terminationDate).toISOString().slice(0, 10) : null,
    terminationNote: row.terminationNote ?? null,
    notes: row.notes ?? null,
    isDemo: Boolean(row.isDemo),
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

export async function listEmployees(params: {
  search?: string;
  status?: string;
  classification?: string;
  siteId?: string;
  page?: number;
  pageSize?: number;
  actor: AuthUser;
}): Promise<{ items: EmployeeDTO[]; total: number; page: number; pageSize: number }> {
  const db = await getDb();
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 25));
  const offset = (page - 1) * pageSize;

  const conditions: string[] = [`e."deletedAt" IS NULL`];
  const values: unknown[] = [];

  if (params.search && params.search.trim()) {
    values.push(`%${params.search.trim()}%`);
    const idx = values.length;
    conditions.push(`(e."employeeCode" ILIKE $${idx} OR e."name" ILIKE $${idx} OR e."phone" ILIKE $${idx} OR COALESCE(e."pan", '') ILIKE $${idx})`);
  }
  if (params.status && params.status !== "ALL") {
    values.push(params.status);
    conditions.push(`e."status" = $${values.length}::"EmployeeStatus"`);
  }
  if (params.classification && params.classification !== "ALL") {
    values.push(params.classification);
    conditions.push(`e."classification" = $${values.length}::"EmployeeClassification"`);
  }
  if (params.siteId && params.siteId !== "ALL") {
    values.push(params.siteId);
    conditions.push(`e."siteId" = $${values.length}`);
  }

  const whereClause = `WHERE ${conditions.join(" AND ")}`;

  const countRes = await db.query<{ count: string }>(
    `SELECT COUNT(*)::text AS "count" FROM "Employee" e ${whereClause}`,
    values
  );
  const total = Number(countRes.rows[0]?.count ?? 0);

  const listValues = [...values, pageSize, offset];
  const res = await db.query<RawEmployeeRow>(
    `SELECT e.*, s."name" AS "siteName"
     FROM "Employee" e
     LEFT JOIN "Site" s ON s."id" = e."siteId"
     ${whereClause}
     ORDER BY e."createdAt" DESC, e."name" ASC
     LIMIT $${listValues.length - 1} OFFSET $${listValues.length}`,
    listValues
  );

  const unmasked = canViewSensitive(params.actor.role);
  return {
    items: res.rows.map((r) => toEmployeeDTO(r, unmasked)),
    total,
    page,
    pageSize,
  };
}

export async function getEmployeeById(id: string, actor: AuthUser): Promise<EmployeeDTO> {
  const db = await getDb();
  const res = await db.query<RawEmployeeRow>(
    `SELECT e.*, s."name" AS "siteName"
     FROM "Employee" e
     LEFT JOIN "Site" s ON s."id" = e."siteId"
     WHERE e."id" = $1 AND e."deletedAt" IS NULL`,
    [id]
  );
  const row = res.rows[0];
  if (!row) {
    throw new AppError("NOT_FOUND", "Employee not found", 404);
  }
  return toEmployeeDTO(row, canViewSensitive(actor.role));
}

export async function createEmployee(
  input: {
    name: string;
    phone: string;
    aadhaar: string;
    pan?: string | null;
    classification?: "GUARD" | "SUPERVISOR";
    status?: "ACTIVE" | "INACTIVE" | "TERMINATED";
    siteId?: string | null;
    salaryMode?: "MONTHLY" | "DAILY";
    baseSalary?: string;
    dailyRate?: string;
    bankAccount?: string | null;
    ifsc?: string | null;
    joiningDate?: string | null;
    notes?: string | null;
  },
  actor: AuthUser,
  ipAddress?: string | null
): Promise<EmployeeDTO> {
  return withTransaction(async (tx) => {
    if (!input.siteId) {
      throw new AppError("VALIDATION_ERROR", "Select a client site to generate the employee ID", 400, {
        siteId: ["A client site is required for the employee ID"],
      });
    }

    const siteCheck = await tx.query<{ id: string; clientId: string }>(
      `SELECT s."id", s."clientId"
       FROM "Site" s
       JOIN "Client" c ON c."id" = s."clientId"
       WHERE s."id" = $1 AND s."deletedAt" IS NULL AND c."deletedAt" IS NULL`,
      [input.siteId]
    );
    const site = siteCheck.rows[0];
    if (!site) {
      throw new AppError("VALIDATION_ERROR", "Selected client site does not exist", 400, {
        siteId: ["Selected client site does not exist"],
      });
    }

    const roleCode = input.classification === "SUPERVISOR" ? "S" : "G";
    const clientCode = site.clientId.slice(0, 6).toUpperCase();
    const employeeCodePrefix = `CL-${clientCode}-${roleCode}-`;
    await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [employeeCodePrefix]);
    const sequenceRes = await tx.query<{ sequence: number }>(
      `SELECT COALESCE(MAX(CAST(SUBSTRING("employeeCode" FROM '[0-9]+$') AS INTEGER)), 0)::int + 1 AS "sequence"
       FROM "Employee" WHERE "employeeCode" LIKE $1`,
      [`${employeeCodePrefix}%`]
    );
    const employeeCode = `${employeeCodePrefix}${String(sequenceRes.rows[0]?.sequence ?? 1).padStart(3, "0")}`;

    const id = newId();
    await tx.query(
      `INSERT INTO "Employee" (
        "id", "employeeCode", "name", "phone", "aadhaar", "pan", "classification", "status",
        "siteId", "salaryMode", "baseSalary", "dailyRate", "bankAccount", "ifsc",
        "joiningDate", "notes", "createdAt", "updatedAt"
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7::"EmployeeClassification", $8::"EmployeeStatus",
        $9, $10::"SalaryMode", $11, $12, $13, $14, $15, $16, NOW(), NOW()
      )`,
      [
        id,
        employeeCode,
        input.name,
        input.phone,
        input.aadhaar,
        input.pan ?? null,
        input.classification ?? "GUARD",
        input.status ?? "ACTIVE",
        input.siteId ?? null,
        input.salaryMode ?? "MONTHLY",
        roundMoney(input.baseSalary ?? "0"),
        roundMoney(input.dailyRate ?? "0"),
        input.bankAccount ?? null,
        input.ifsc ?? null,
        input.joiningDate ? new Date(`${input.joiningDate}T00:00:00+05:30`).toISOString() : null,
        input.notes ?? null,
      ]
    );

    const createdRes = await tx.query<RawEmployeeRow>(
      `SELECT e.*, s."name" AS "siteName"
       FROM "Employee" e LEFT JOIN "Site" s ON s."id" = e."siteId"
       WHERE e."id" = $1`,
      [id]
    );
    const created = createdRes.rows[0]!;

    await recordAuditEvent(tx, {
      entityType: "Employee",
      entityId: id,
      action: "CREATE",
      afterJson: created,
      actorId: actor.id,
      actorName: actor.operatorName,
      ipAddress,
    });

    return toEmployeeDTO(created, canViewSensitive(actor.role));
  });
}

export async function updateEmployee(
  id: string,
  input: Record<string, unknown>,
  actor: AuthUser,
  ipAddress?: string | null
): Promise<EmployeeDTO> {
  return withTransaction(async (tx) => {
    const beforeRes = await tx.query<RawEmployeeRow>(
      `SELECT e.*, s."name" AS "siteName"
       FROM "Employee" e LEFT JOIN "Site" s ON s."id" = e."siteId"
       WHERE e."id" = $1 AND e."deletedAt" IS NULL`,
      [id]
    );
    const before = beforeRes.rows[0];
    if (!before) {
      throw new AppError("NOT_FOUND", "Employee not found", 404);
    }

    const nextStatus = (input.status as string | undefined) ?? before.status;
    if (nextStatus === "TERMINATED" && !input.terminationDate && !before.terminationDate) {
      input.terminationDate = new Date().toISOString().slice(0, 10);
    }

    const fields: Array<[string, unknown, string?]> = [
      ["name", input.name],
      ["phone", input.phone],
      ["aadhaar", input.aadhaar],
      ["pan", input.pan],
      ["classification", input.classification, '"EmployeeClassification"'],
      ["status", input.status, '"EmployeeStatus"'],
      ["siteId", input.siteId],
      ["salaryMode", input.salaryMode, '"SalaryMode"'],
      ["baseSalary", input.baseSalary !== undefined ? roundMoney(String(input.baseSalary)) : undefined],
      ["dailyRate", input.dailyRate !== undefined ? roundMoney(String(input.dailyRate)) : undefined],
      ["bankAccount", input.bankAccount],
      ["ifsc", input.ifsc],
      [
        "joiningDate",
        input.joiningDate !== undefined
          ? input.joiningDate
            ? new Date(`${String(input.joiningDate)}T00:00:00+05:30`).toISOString()
            : null
          : undefined,
      ],
      [
        "terminationDate",
        input.terminationDate !== undefined
          ? input.terminationDate
            ? new Date(`${String(input.terminationDate)}T00:00:00+05:30`).toISOString()
            : null
          : undefined,
      ],
      ["terminationNote", input.terminationNote],
      ["notes", input.notes],
    ];

    const sets: string[] = [`"updatedAt" = NOW()`];
    const params: unknown[] = [];
    for (const [col, val, cast] of fields) {
      if (val !== undefined) {
        params.push(val);
        const castSuffix = cast ? `::${cast}` : "";
        sets.push(`"${col}" = $${params.length}${castSuffix}`);
      }
    }
    params.push(id);

    await tx.query(
      `UPDATE "Employee" SET ${sets.join(", ")} WHERE "id" = $${params.length}`,
      params
    );

    const afterRes = await tx.query<RawEmployeeRow>(
      `SELECT e.*, s."name" AS "siteName"
       FROM "Employee" e LEFT JOIN "Site" s ON s."id" = e."siteId"
       WHERE e."id" = $1`,
      [id]
    );
    const after = afterRes.rows[0]!;

    await recordAuditEvent(tx, {
      entityType: "Employee",
      entityId: id,
      action: "UPDATE",
      reason: typeof input.reason === "string" ? input.reason : undefined,
      beforeJson: before,
      afterJson: after,
      actorId: actor.id,
      actorName: actor.operatorName,
      ipAddress,
    });

    return toEmployeeDTO(after, canViewSensitive(actor.role));
  });
}

export async function deleteEmployee(
  id: string,
  reason: string,
  actor: AuthUser,
  ipAddress?: string | null
): Promise<{ mode: "HARD_DELETED" | "ARCHIVED_TERMINATED"; message: string }> {
  return withTransaction(async (tx) => {
    const existingRes = await tx.query<RawEmployeeRow>(
      `SELECT * FROM "Employee" WHERE "id" = $1 AND "deletedAt" IS NULL`,
      [id]
    );
    const existing = existingRes.rows[0];
    if (!existing) {
      throw new AppError("NOT_FOUND", "Employee not found", 404);
    }

    const linkRes = await tx.query<{
      attendanceCount: string;
      advanceCount: string;
      payrollCount: string;
      paymentCount: string;
    }>(
      `SELECT
        (SELECT COUNT(*) FROM "AttendanceEntry" WHERE "employeeId" = $1)::text AS "attendanceCount",
        (SELECT COUNT(*) FROM "Advance" WHERE "employeeId" = $1)::text AS "advanceCount",
        (SELECT COUNT(*) FROM "PayrollLine" WHERE "employeeId" = $1)::text AS "payrollCount",
        (SELECT COUNT(*) FROM "SalaryPayment" WHERE "employeeId" = $1)::text AS "paymentCount"`,
      [id]
    );
    const links = linkRes.rows[0]!;
    const hasLinkedRecords =
      Number(links.attendanceCount) > 0 ||
      Number(links.advanceCount) > 0 ||
      Number(links.payrollCount) > 0 ||
      Number(links.paymentCount) > 0;

    if (hasLinkedRecords) {
      await tx.query(
        `UPDATE "Employee"
         SET "status" = 'TERMINATED', "terminationDate" = COALESCE("terminationDate", NOW()),
             "terminationNote" = $2, "deletedAt" = NOW(), "updatedAt" = NOW()
         WHERE "id" = $1`,
        [id, reason]
      );

      await recordAuditEvent(tx, {
        entityType: "Employee",
        entityId: id,
        action: "SOFT_DELETE_WITH_HISTORY",
        reason,
        beforeJson: existing,
        afterJson: { ...existing, status: "TERMINATED", deletedAt: new Date().toISOString(), links },
        actorId: actor.id,
        actorName: actor.operatorName,
        ipAddress,
      });

      return {
        mode: "ARCHIVED_TERMINATED",
        message: `Employee archived and marked TERMINATED. Historical records preserved (attendance: ${links.attendanceCount}, advances: ${links.advanceCount}, payroll: ${links.payrollCount}, payments: ${links.paymentCount}).`,
      };
    }

    await tx.query(`DELETE FROM "Employee" WHERE "id" = $1`, [id]);

    await recordAuditEvent(tx, {
      entityType: "Employee",
      entityId: id,
      action: "DELETE",
      reason,
      beforeJson: existing,
      afterJson: null,
      actorId: actor.id,
      actorName: actor.operatorName,
      ipAddress,
    });

    return {
      mode: "HARD_DELETED",
      message: "Employee permanently deleted (no linked attendance or financial records existed).",
    };
  });
}
