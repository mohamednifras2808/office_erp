import { closeDb, getDb } from "../src/server/db/client";
import { compareMoney, computePaymentStatus, roundMoney } from "../src/lib/money";

async function main() {
  const db = await getDb();
  let failures = 0;

  const runs = await db.query<{
    id: string;
    periodMonth: string;
    version: number;
    grossTotal: string;
    deductionTotal: string;
    netTotal: string;
  }>(`SELECT "id", "periodMonth", "version", "grossTotal", "deductionTotal", "netTotal" FROM "PayrollRun"`);

  for (const r of runs.rows) {
    const sumLines = await db.query<{ gross: string; ded: string; net: string }>(
      `SELECT COALESCE(SUM("grossPay"), 0)::text AS "gross",
              COALESCE(SUM("advanceDeduction" + "otherDeduction"), 0)::text AS "ded",
              COALESCE(SUM("netPay"), 0)::text AS "net"
       FROM "PayrollLine" WHERE "payrollRunId" = $1`,
      [r.id]
    );
    const s = sumLines.rows[0]!;
    if (
      compareMoney(r.grossTotal, s.gross) !== 0 ||
      compareMoney(r.netTotal, s.net) !== 0
    ) {
      console.error(`MISMATCH in PayrollRun ${r.id} (${r.periodMonth} v${r.version})`);
      failures++;
    }
  }

  const lines = await db.query<{
    id: string;
    netPay: string;
    paidAmount: string;
    status: string;
  }>(`SELECT "id", "netPay", "paidAmount", "status" FROM "PayrollLine"`);

  for (const l of lines.rows) {
    const sumPay = await db.query<{ total: string }>(
      `SELECT COALESCE(SUM("amount"), 0)::text AS "total" FROM "SalaryPayment" WHERE "payrollLineId" = $1`,
      [l.id]
    );
    const actualPaid = roundMoney(sumPay.rows[0]!.total);
    const expectedStatus = computePaymentStatus(l.netPay, actualPaid);
    if (compareMoney(l.paidAmount, actualPaid) !== 0 || l.status !== expectedStatus) {
      console.error(`MISMATCH in PayrollLine ${l.id}: paid=${l.paidAmount} vs ${actualPaid}, status=${l.status} vs ${expectedStatus}`);
      failures++;
    }
  }

  const invoices = await db.query<{
    id: string;
    totalAmount: string;
    paidAmount: string;
    status: string;
  }>(`SELECT "id", "totalAmount", "paidAmount", "status" FROM "ClientInvoice"`);

  for (const inv of invoices.rows) {
    const sumPay = await db.query<{ total: string }>(
      `SELECT COALESCE(SUM("amount"), 0)::text AS "total" FROM "ClientPayment" WHERE "clientInvoiceId" = $1`,
      [inv.id]
    );
    const actualPaid = roundMoney(sumPay.rows[0]!.total);
    const expectedStatus = computePaymentStatus(inv.totalAmount, actualPaid);
    if (compareMoney(inv.paidAmount, actualPaid) !== 0 || inv.status !== expectedStatus) {
      console.error(`MISMATCH in ClientInvoice ${inv.id}: paid=${inv.paidAmount} vs ${actualPaid}, status=${inv.status} vs ${expectedStatus}`);
      failures++;
    }
  }

  await closeDb();

  if (failures > 0) {
    console.error(`Reconciliation failed with ${failures} mismatch(es).`);
    process.exit(1);
  }
  console.log(
    `Reconciliation passed: ${runs.rows.length} payroll runs, ${lines.rows.length} payroll lines, ${invoices.rows.length} client invoices verified.`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
