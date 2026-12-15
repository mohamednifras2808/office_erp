import Decimal from "decimal.js";

Decimal.set({ precision: 20, rounding: Decimal.ROUND_HALF_UP });

export type MoneyInput = string | number | Decimal;

export function toDecimal(value: MoneyInput): Decimal {
  if (value instanceof Decimal) {
    return value;
  }
  const normalized = typeof value === "string" ? value.trim() : value;
  if (normalized === "" || normalized === null || normalized === undefined) {
    return new Decimal(0);
  }
  return new Decimal(normalized);
}

export function roundMoney(value: MoneyInput): string {
  return toDecimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

export function addMoney(a: MoneyInput, b: MoneyInput): string {
  return toDecimal(a).plus(toDecimal(b)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

export function subMoney(a: MoneyInput, b: MoneyInput): string {
  return toDecimal(a).minus(toDecimal(b)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

export function mulMoney(a: MoneyInput, b: MoneyInput): string {
  return toDecimal(a).times(toDecimal(b)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

export function divMoney(a: MoneyInput, b: MoneyInput): string {
  const divisor = toDecimal(b);
  if (divisor.isZero()) {
    throw new Error("Division by zero in money calculation");
  }
  return toDecimal(a).dividedBy(divisor).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

export function compareMoney(a: MoneyInput, b: MoneyInput): number {
  return toDecimal(a).comparedTo(toDecimal(b));
}

export function formatINR(value: MoneyInput): string {
  const num = toDecimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const isNeg = num.isNegative();
  const absStr = num.abs().toFixed(2);
  const [intPart = "0", decPart = "00"] = absStr.split(".");
  // Indian numbering system: 12,34,567.00
  const lastThree = intPart.slice(-3);
  const remaining = intPart.slice(0, -3);
  const formattedInt =
    remaining.length > 0
      ? `${remaining.replace(/\B(?=(\d{2})+(?!\d))/g, ",")},${lastThree}`
      : lastThree;
  const sign = isNeg ? "-" : "";
  return `${sign}₹${formattedInt}.${decPart}`;
}

export function computePaymentStatus(total: MoneyInput, paid: MoneyInput): "UNPAID" | "PARTIAL" | "PAID" {
  const t = toDecimal(total);
  const p = toDecimal(paid);
  if (p.lte(0)) {
    return "UNPAID";
  }
  if (p.gte(t)) {
    return "PAID";
  }
  return "PARTIAL";
}
