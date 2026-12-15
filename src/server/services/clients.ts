import { getDb, newId, withTransaction } from "../db/client";
import { recordAuditEvent } from "../audit";
import type { AuthUser } from "../auth";
import { AppError } from "../errors";
import { roundMoney } from "@/lib/money";

export interface ClientDTO {
  id: string;
  name: string;
  contactName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  address: string | null;
  pan: string | null;
  gstin: string | null;
  status: "ACTIVE" | "INACTIVE";
  siteCount: number;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SiteDTO {
  id: string;
  clientId: string;
  clientName: string;
  name: string;
  address: string | null;
  guardRate: string;
  supervisorRate: string;
  requiredGuards: number;
  status: "ACTIVE" | "INACTIVE";
  assignedEmployees: number;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export async function listClients(params: {
  search?: string;
  status?: string;
  page?: number;
  pageSize?: number;
}): Promise<{ items: ClientDTO[]; total: number; page: number; pageSize: number }> {
  const db = await getDb();
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 25));
  const offset = (page - 1) * pageSize;

  const conditions: string[] = [`c."deletedAt" IS NULL`];
  const values: unknown[] = [];

  if (params.search && params.search.trim()) {
    values.push(`%${params.search.trim()}%`);
    const idx = values.length;
    conditions.push(`(c."name" ILIKE $${idx} OR COALESCE(c."contactName", '') ILIKE $${idx} OR COALESCE(c."contactPhone", '') ILIKE $${idx})`);
  }
  if (params.status && params.status !== "ALL") {
    values.push(params.status);
    conditions.push(`c."status" = $${values.length}::"EntityStatus"`);
  }

  const whereClause = `WHERE ${conditions.join(" AND ")}`;
  const countRes = await db.query<{ count: string }>(
    `SELECT COUNT(*)::text AS "count" FROM "Client" c ${whereClause}`,
    values
  );
  const total = Number(countRes.rows[0]?.count ?? 0);

  const listValues = [...values, pageSize, offset];
  const res = await db.query<ClientDTO & Record<string, unknown>>(
    `SELECT c."id", c."name", c."contactName", c."contactPhone", c."contactEmail",
            c."address", c."pan", c."gstin", c."status", c."isDemo", c."createdAt", c."updatedAt",
            (SELECT COUNT(*)::int FROM "Site" s WHERE s."clientId" = c."id" AND s."deletedAt" IS NULL) AS "siteCount"
     FROM "Client" c
     ${whereClause}
     ORDER BY c."name" ASC
     LIMIT $${listValues.length - 1} OFFSET $${listValues.length}`,
    listValues
  );

  return {
    items: res.rows.map((r) => ({
      ...r,
      siteCount: Number(r.siteCount ?? 0),
      createdAt: new Date(r.createdAt).toISOString(),
      updatedAt: new Date(r.updatedAt).toISOString(),
    })),
    total,
    page,
    pageSize,
  };
}

export async function createClient(
  input: {
    name: string;
    contactName?: string | null;
    contactPhone?: string | null;
    contactEmail?: string | null;
    address?: string | null;
    pan?: string | null;
    gstin?: string | null;
    status?: "ACTIVE" | "INACTIVE";
  },
  actor: AuthUser,
  ipAddress?: string | null
): Promise<ClientDTO> {
  return withTransaction(async (tx) => {
    const id = newId();
    await tx.query(
      `INSERT INTO "Client" (
        "id", "name", "contactName", "contactPhone", "contactEmail",
        "address", "pan", "gstin", "status", "createdAt", "updatedAt"
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::"EntityStatus", NOW(), NOW())`,
      [
        id,
        input.name,
        input.contactName ?? null,
        input.contactPhone ?? null,
        input.contactEmail ?? null,
        input.address ?? null,
        input.pan ?? null,
        input.gstin ?? null,
        input.status ?? "ACTIVE",
      ]
    );

    const res = await tx.query<ClientDTO & Record<string, unknown>>(
      `SELECT *, 0::int AS "siteCount" FROM "Client" WHERE "id" = $1`,
      [id]
    );
    const created = res.rows[0]!;

    await recordAuditEvent(tx, {
      entityType: "Client",
      entityId: id,
      action: "CREATE",
      afterJson: created,
      actorId: actor.id,
      actorName: actor.operatorName,
      ipAddress,
    });

    return {
      ...created,
      createdAt: new Date(created.createdAt).toISOString(),
      updatedAt: new Date(created.updatedAt).toISOString(),
    };
  });
}

export async function updateClient(
  id: string,
  input: Record<string, unknown>,
  actor: AuthUser,
  ipAddress?: string | null
): Promise<ClientDTO> {
  return withTransaction(async (tx) => {
    const beforeRes = await tx.query<ClientDTO & Record<string, unknown>>(
      `SELECT * FROM "Client" WHERE "id" = $1 AND "deletedAt" IS NULL`,
      [id]
    );
    const before = beforeRes.rows[0];
    if (!before) {
      throw new AppError("NOT_FOUND", "Client not found", 404);
    }

    const fields: Array<[string, unknown, string?]> = [
      ["name", input.name],
      ["contactName", input.contactName],
      ["contactPhone", input.contactPhone],
      ["contactEmail", input.contactEmail],
      ["address", input.address],
      ["pan", input.pan],
      ["gstin", input.gstin],
      ["status", input.status, '"EntityStatus"'],
    ];
    const sets: string[] = [`"updatedAt" = NOW()`];
    const params: unknown[] = [];
    for (const [col, val, cast] of fields) {
      if (val !== undefined) {
        params.push(val);
        sets.push(`"${col}" = $${params.length}${cast ? `::${cast}` : ""}`);
      }
    }
    params.push(id);

    await tx.query(`UPDATE "Client" SET ${sets.join(", ")} WHERE "id" = $${params.length}`, params);

    const afterRes = await tx.query<ClientDTO & Record<string, unknown>>(
      `SELECT c.*, (SELECT COUNT(*)::int FROM "Site" s WHERE s."clientId" = c."id" AND s."deletedAt" IS NULL) AS "siteCount"
       FROM "Client" c WHERE c."id" = $1`,
      [id]
    );
    const after = afterRes.rows[0]!;

    await recordAuditEvent(tx, {
      entityType: "Client",
      entityId: id,
      action: "UPDATE",
      beforeJson: before,
      afterJson: after,
      actorId: actor.id,
      actorName: actor.operatorName,
      ipAddress,
    });

    return {
      ...after,
      siteCount: Number(after.siteCount ?? 0),
      createdAt: new Date(after.createdAt).toISOString(),
      updatedAt: new Date(after.updatedAt).toISOString(),
    };
  });
}

export async function deleteClient(
  id: string,
  reason: string,
  actor: AuthUser,
  ipAddress?: string | null
): Promise<{ mode: "HARD_DELETED" | "ARCHIVED"; message: string }> {
  return withTransaction(async (tx) => {
    const beforeRes = await tx.query<ClientDTO & Record<string, unknown>>(
      `SELECT * FROM "Client" WHERE "id" = $1 AND "deletedAt" IS NULL`,
      [id]
    );
    const before = beforeRes.rows[0];
    if (!before) {
      throw new AppError("NOT_FOUND", "Client not found", 404);
    }

    const linkRes = await tx.query<{ siteCount: string; invoiceCount: string; paymentCount: string }>(
      `SELECT
        (SELECT COUNT(*) FROM "Site" WHERE "clientId" = $1 AND "deletedAt" IS NULL)::text AS "siteCount",
        (SELECT COUNT(*) FROM "ClientInvoice" WHERE "clientId" = $1)::text AS "invoiceCount",
        (SELECT COUNT(*) FROM "ClientPayment" WHERE "clientId" = $1)::text AS "paymentCount"`,
      [id]
    );
    const links = linkRes.rows[0]!;
    if (Number(links.siteCount) > 0) {
      throw new AppError(
        "CONFLICT",
        `Cannot delete client with ${links.siteCount} active site(s). Delete or reassign the sites first.`,
        409
      );
    }

    const hasFinance = Number(links.invoiceCount) > 0 || Number(links.paymentCount) > 0;
    if (hasFinance) {
      await tx.query(
        `UPDATE "Client" SET "status" = 'INACTIVE', "deletedAt" = NOW(), "updatedAt" = NOW() WHERE "id" = $1`,
        [id]
      );
      await recordAuditEvent(tx, {
        entityType: "Client",
        entityId: id,
        action: "SOFT_DELETE_WITH_HISTORY",
        reason,
        beforeJson: before,
        afterJson: { ...before, status: "INACTIVE", deletedAt: new Date().toISOString() },
        actorId: actor.id,
        actorName: actor.operatorName,
        ipAddress,
      });
      return {
        mode: "ARCHIVED",
        message: "Client archived to preserve historical invoices and collections.",
      };
    }

    await tx.query(`DELETE FROM "Client" WHERE "id" = $1`, [id]);
    await recordAuditEvent(tx, {
      entityType: "Client",
      entityId: id,
      action: "DELETE",
      reason,
      beforeJson: before,
      afterJson: null,
      actorId: actor.id,
      actorName: actor.operatorName,
      ipAddress,
    });
    return { mode: "HARD_DELETED", message: "Client deleted." };
  });
}

export async function listSites(params: {
  search?: string;
  clientId?: string;
  status?: string;
  page?: number;
  pageSize?: number;
}): Promise<{ items: SiteDTO[]; total: number; page: number; pageSize: number }> {
  const db = await getDb();
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 50));
  const offset = (page - 1) * pageSize;

  const conditions: string[] = [`s."deletedAt" IS NULL`];
  const values: unknown[] = [];

  if (params.search && params.search.trim()) {
    values.push(`%${params.search.trim()}%`);
    const idx = values.length;
    conditions.push(`(s."name" ILIKE $${idx} OR c."name" ILIKE $${idx})`);
  }
  if (params.clientId) {
    values.push(params.clientId);
    conditions.push(`s."clientId" = $${values.length}`);
  }
  if (params.status && params.status !== "ALL") {
    values.push(params.status);
    conditions.push(`s."status" = $${values.length}::"EntityStatus"`);
  }

  const whereClause = `WHERE ${conditions.join(" AND ")}`;
  const countRes = await db.query<{ count: string }>(
    `SELECT COUNT(*)::text AS "count" FROM "Site" s JOIN "Client" c ON c."id" = s."clientId" ${whereClause}`,
    values
  );
  const total = Number(countRes.rows[0]?.count ?? 0);

  const listValues = [...values, pageSize, offset];
  const res = await db.query<SiteDTO & Record<string, unknown>>(
    `SELECT s."id", s."clientId", c."name" AS "clientName", s."name", s."address",
            s."guardRate", s."supervisorRate", s."requiredGuards", s."status", s."isDemo",
            s."createdAt", s."updatedAt",
            (SELECT COUNT(*)::int FROM "Employee" e WHERE e."siteId" = s."id" AND e."deletedAt" IS NULL AND e."status" = 'ACTIVE') AS "assignedEmployees"
     FROM "Site" s
     JOIN "Client" c ON c."id" = s."clientId"
     ${whereClause}
     ORDER BY c."name" ASC, s."name" ASC
     LIMIT $${listValues.length - 1} OFFSET $${listValues.length}`,
    listValues
  );

  return {
    items: res.rows.map((r) => ({
      ...r,
      guardRate: roundMoney(r.guardRate ?? "0"),
      supervisorRate: roundMoney(r.supervisorRate ?? "0"),
      requiredGuards: Number(r.requiredGuards ?? 0),
      assignedEmployees: Number(r.assignedEmployees ?? 0),
      createdAt: new Date(r.createdAt).toISOString(),
      updatedAt: new Date(r.updatedAt).toISOString(),
    })),
    total,
    page,
    pageSize,
  };
}

export async function createSite(
  input: {
    clientId: string;
    name: string;
    address?: string | null;
    guardRate?: string;
    supervisorRate?: string;
    requiredGuards?: number;
    status?: "ACTIVE" | "INACTIVE";
  },
  actor: AuthUser,
  ipAddress?: string | null
): Promise<SiteDTO> {
  return withTransaction(async (tx) => {
    const clientCheck = await tx.query<{ id: string; name: string }>(
      `SELECT "id", "name" FROM "Client" WHERE "id" = $1 AND "deletedAt" IS NULL`,
      [input.clientId]
    );
    if (!clientCheck.rows[0]) {
      throw new AppError("VALIDATION_ERROR", "Client not found", 400, {
        clientId: ["Selected client does not exist"],
      });
    }

    const id = newId();
    await tx.query(
      `INSERT INTO "Site" (
        "id", "clientId", "name", "address", "guardRate", "supervisorRate",
        "requiredGuards", "status", "createdAt", "updatedAt"
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::"EntityStatus", NOW(), NOW())`,
      [
        id,
        input.clientId,
        input.name,
        input.address ?? null,
        roundMoney(input.guardRate ?? "0"),
        roundMoney(input.supervisorRate ?? "0"),
        input.requiredGuards ?? 1,
        input.status ?? "ACTIVE",
      ]
    );

    const res = await tx.query<SiteDTO & Record<string, unknown>>(
      `SELECT s.*, c."name" AS "clientName", 0::int AS "assignedEmployees"
       FROM "Site" s JOIN "Client" c ON c."id" = s."clientId"
       WHERE s."id" = $1`,
      [id]
    );
    const created = res.rows[0]!;

    await recordAuditEvent(tx, {
      entityType: "Site",
      entityId: id,
      action: "CREATE",
      afterJson: created,
      actorId: actor.id,
      actorName: actor.operatorName,
      ipAddress,
    });

    return {
      ...created,
      guardRate: roundMoney(created.guardRate ?? "0"),
      supervisorRate: roundMoney(created.supervisorRate ?? "0"),
      createdAt: new Date(created.createdAt).toISOString(),
      updatedAt: new Date(created.updatedAt).toISOString(),
    };
  });
}

export async function updateSite(
  id: string,
  input: Record<string, unknown>,
  actor: AuthUser,
  ipAddress?: string | null
): Promise<SiteDTO> {
  return withTransaction(async (tx) => {
    const beforeRes = await tx.query<SiteDTO & Record<string, unknown>>(
      `SELECT * FROM "Site" WHERE "id" = $1 AND "deletedAt" IS NULL`,
      [id]
    );
    const before = beforeRes.rows[0];
    if (!before) {
      throw new AppError("NOT_FOUND", "Site not found", 404);
    }

    const fields: Array<[string, unknown, string?]> = [
      ["clientId", input.clientId],
      ["name", input.name],
      ["address", input.address],
      ["guardRate", input.guardRate !== undefined ? roundMoney(String(input.guardRate)) : undefined],
      ["supervisorRate", input.supervisorRate !== undefined ? roundMoney(String(input.supervisorRate)) : undefined],
      ["requiredGuards", input.requiredGuards],
      ["status", input.status, '"EntityStatus"'],
    ];

    const sets: string[] = [`"updatedAt" = NOW()`];
    const params: unknown[] = [];
    for (const [col, val, cast] of fields) {
      if (val !== undefined) {
        params.push(val);
        sets.push(`"${col}" = $${params.length}${cast ? `::${cast}` : ""}`);
      }
    }
    params.push(id);

    await tx.query(`UPDATE "Site" SET ${sets.join(", ")} WHERE "id" = $${params.length}`, params);

    const afterRes = await tx.query<SiteDTO & Record<string, unknown>>(
      `SELECT s.*, c."name" AS "clientName",
              (SELECT COUNT(*)::int FROM "Employee" e WHERE e."siteId" = s."id" AND e."deletedAt" IS NULL AND e."status" = 'ACTIVE') AS "assignedEmployees"
       FROM "Site" s JOIN "Client" c ON c."id" = s."clientId"
       WHERE s."id" = $1`,
      [id]
    );
    const after = afterRes.rows[0]!;

    await recordAuditEvent(tx, {
      entityType: "Site",
      entityId: id,
      action: "UPDATE",
      beforeJson: before,
      afterJson: after,
      actorId: actor.id,
      actorName: actor.operatorName,
      ipAddress,
    });

    return {
      ...after,
      guardRate: roundMoney(after.guardRate ?? "0"),
      supervisorRate: roundMoney(after.supervisorRate ?? "0"),
      createdAt: new Date(after.createdAt).toISOString(),
      updatedAt: new Date(after.updatedAt).toISOString(),
    };
  });
}

export async function deleteSite(
  id: string,
  reason: string,
  actor: AuthUser,
  ipAddress?: string | null
): Promise<{ mode: "HARD_DELETED" | "ARCHIVED"; message: string }> {
  return withTransaction(async (tx) => {
    const beforeRes = await tx.query<SiteDTO & Record<string, unknown>>(
      `SELECT * FROM "Site" WHERE "id" = $1 AND "deletedAt" IS NULL`,
      [id]
    );
    const before = beforeRes.rows[0];
    if (!before) {
      throw new AppError("NOT_FOUND", "Site not found", 404);
    }

    const linkRes = await tx.query<{ attendanceCount: string; payrollCount: string }>(
      `SELECT
        (SELECT COUNT(*) FROM "AttendanceEntry" WHERE "siteId" = $1)::text AS "attendanceCount",
        (SELECT COUNT(*) FROM "PayrollLine" WHERE "siteId" = $1)::text AS "payrollCount"`,
      [id]
    );
    const links = linkRes.rows[0]!;
    const hasHistory = Number(links.attendanceCount) > 0 || Number(links.payrollCount) > 0;

    await tx.query(`UPDATE "Employee" SET "siteId" = NULL WHERE "siteId" = $1`, [id]);

    if (hasHistory) {
      await tx.query(
        `UPDATE "Site" SET "status" = 'INACTIVE', "deletedAt" = NOW(), "updatedAt" = NOW() WHERE "id" = $1`,
        [id]
      );
      await recordAuditEvent(tx, {
        entityType: "Site",
        entityId: id,
        action: "SOFT_DELETE_WITH_HISTORY",
        reason,
        beforeJson: before,
        afterJson: { ...before, status: "INACTIVE", deletedAt: new Date().toISOString() },
        actorId: actor.id,
        actorName: actor.operatorName,
        ipAddress,
      });
      return { mode: "ARCHIVED", message: "Site archived to preserve attendance and payroll history." };
    }

    await tx.query(`DELETE FROM "Site" WHERE "id" = $1`, [id]);
    await recordAuditEvent(tx, {
      entityType: "Site",
      entityId: id,
      action: "DELETE",
      reason,
      beforeJson: before,
      afterJson: null,
      actorId: actor.id,
      actorName: actor.operatorName,
      ipAddress,
    });
    return { mode: "HARD_DELETED", message: "Site deleted." };
  });
}
