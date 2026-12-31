/* eslint-disable  @typescript-eslint/no-explicit-any */
import { FilterOperator } from "../plugin";

// compareValue compares a value read from an event with b based on the operator.
// present tells whether the value's path exists in the event, which exists / not exists need:
// a present null or "" value exists, unlike for is not empty.
export function compareValue(
  a: any,
  present: boolean,
  b: any,
  operator: FilterOperator,
): boolean {
  switch (operator) {
    case FilterOperator.EXISTS:
      return present;
    case FilterOperator.NOT_EXISTS:
      return !present;
  }

  return compare(a, b, operator);
}

// compare is true when any item of b matches a, or for not in, when no item of b equals a.
function compare(a: any, b: any, operator: FilterOperator): boolean {
  let listB: any[];
  if (Array.isArray(b)) {
    listB = b;
  } else if (
    b === null ||
    typeof b === "string" ||
    typeof b === "number" ||
    typeof b === "boolean"
  ) {
    listB = [b];
  } else {
    return false;
  }

  if (operator === FilterOperator.NOT_IN) {
    return !listB.some((itemB) => typedEquals(a, itemB));
  }

  return listB.some((itemB) => compareItem(a, itemB, operator));
}

function compareItem(a: any, b: any, operator: FilterOperator): boolean {
  switch (operator) {
    case FilterOperator.EQUALS:
    case FilterOperator.IN:
      return typedEquals(a, b);
    case FilterOperator.NOT_EQUALS:
      return !typedEquals(a, b);
    case FilterOperator.CONTAINS:
      return withStrings(a, b, (sa, sb) => sa.includes(sb));
    case FilterOperator.NOT_CONTAINS:
      return !withStrings(a, b, (sa, sb) => sa.includes(sb));
    case FilterOperator.STARTS_WITH:
      return withStrings(a, b, (sa, sb) => sa.startsWith(sb));
    case FilterOperator.ENDS_WITH:
      return withStrings(a, b, (sa, sb) => sa.endsWith(sb));
    case FilterOperator.GREATER_THAN:
      return withNumbers(a, b, (na, nb) => na > nb);
    case FilterOperator.GREATER_THAN_OR_EQ:
      return withNumbers(a, b, (na, nb) => na >= nb);
    case FilterOperator.LESS_THAN:
      return withNumbers(a, b, (na, nb) => na < nb);
    case FilterOperator.LESS_THAN_OR_EQ:
      return withNumbers(a, b, (na, nb) => na <= nb);
    case FilterOperator.EMPTY:
      return isEmpty(a);
    case FilterOperator.NOT_EMPTY:
      return !isEmpty(a);
  }

  return false;
}

// typedEquals coerces b to a's type when a is a number or a boolean, and compares strings otherwise.
function typedEquals(a: any, b: any): boolean {
  if (typeof a === "number") {
    const nb = toNumber(b);
    return nb !== undefined && a === nb;
  }
  if (typeof a === "boolean") {
    const bb = toBoolean(b);
    return bb !== undefined && a === bb;
  }

  return withStrings(a, b, (sa, sb) => sa === sb);
}

// Strings read as numbers: decimals, exponents, infinity and NaN. Hex and digit separators are not.
const FLOAT_PATTERN =
  /^[+-]?((\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?|inf|infinity|nan)$/i;

function toNumber(v: any): number | undefined {
  if (typeof v === "number") {
    return v;
  }
  if (typeof v === "string" && FLOAT_PATTERN.test(v)) {
    const lower = v.toLowerCase();
    if (lower.endsWith("inf") || lower.endsWith("infinity")) {
      return lower.startsWith("-") ? -Infinity : Infinity;
    }
    return Number(v);
  }

  return undefined;
}

// Strings read as booleans.
const TRUE_STRINGS = ["1", "t", "T", "TRUE", "true", "True"];
const FALSE_STRINGS = ["0", "f", "F", "FALSE", "false", "False"];

function toBoolean(v: any): boolean | undefined {
  if (typeof v === "boolean") {
    return v;
  }
  if (TRUE_STRINGS.includes(v)) {
    return true;
  }
  if (FALSE_STRINGS.includes(v)) {
    return false;
  }

  return undefined;
}

// withStrings applies fn when a is a string and b is a string or a list of exactly one string,
// and is false otherwise.
function withStrings(
  a: any,
  b: any,
  fn: (a: string, b: string) => boolean,
): boolean {
  const sb = Array.isArray(b) && b.length === 1 ? b[0] : b;
  if (typeof a !== "string" || typeof sb !== "string") {
    return false;
  }

  return fn(a, sb);
}

function withNumbers(
  a: any,
  b: any,
  fn: (a: number, b: number) => boolean,
): boolean {
  if (typeof a !== "number" || typeof b !== "number") {
    return false;
  }

  return fn(a, b);
}

function isEmpty(a: any): boolean {
  return a === null || a === undefined || a === "" || a === 0;
}
