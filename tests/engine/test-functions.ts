/**
 * Comprehensive Test Suite for Spreadsheet Functions
 * Run with: npx tsx tests/engine/test-functions.ts
 */

import { functionRegistry } from "../../src/engine/registry";
import type { FunctionContext } from "../../src/engine/registry";
import "../../src/engine/functions"; // Load all functions

// Test result tracking
let passedTests = 0;
let failedTests = 0;
const failures: string[] = [];

// Helper to create mock context
const createMockContext = (
  cellData: Record<string, any> = {},
  rangeData: Record<string, any[]> = {},
  rawRangeData?: Record<string, any[]>,
): FunctionContext => {
  return {
    functionName: "",
    getCellValue: (ref: string) => {
      // Handle sheet refs
      if (ref.includes("!")) {
        const cleanRef = ref.split("!")[1];
        return cellData[cleanRef] ?? 0;
      }
      return cellData[ref] ?? 0;
    },
    getRangeValues: (range: string) => {
      return rangeData[range] ?? rawRangeData?.[range] ?? [];
    },
    getRangeValuesRaw: (range: string) => {
      return rawRangeData?.[range] ?? rangeData[range] ?? [];
    },
    evaluateFormula: (written: string) => {
      // Simple mock evaluator. A numeric cell written in a comparison reads as its value (`A1>20`), as
      // the engine's evaluator reads it; IFS hands its conditions here, as IF does.
      const formula = written.replace(/\b([A-Z]{1,3}\d+)\b(?=\s*[<>=!])|(?<=[<>=!]\s*)\b([A-Z]{1,3}\d+)\b/g, (ref: string) => {
        const value = cellData[ref];
        return typeof value === "number" ? String(value) : ref;
      });
      if (!isNaN(Number(formula))) return Number(formula);
      if (formula.startsWith('"') && formula.endsWith('"')) return formula.slice(1, -1);
      if (formula.startsWith("'") && formula.endsWith("'")) return formula.slice(1, -1);
      // Handle simple comparisons
      const compMatch = formula.match(/^(\d+(?:\.\d+)?)\s*([<>=!]+)\s*(\d+(?:\.\d+)?)$/);
      if (compMatch) {
        const [, left, op, right] = compMatch;
        const l = Number(left);
        const r = Number(right);
        switch (op) {
          case ">":
            return l > r;
          case "<":
            return l < r;
          case ">=":
            return l >= r;
          case "<=":
            return l <= r;
          case "=":
          case "==":
            return l === r;
          case "<>":
          case "!=":
            return l !== r;
        }
      }
      return formula;
    },
  };
};

const DEFAULT_TOLERANCE = 0.001;

// Test runner
const runTest = (
  category: string,
  name: string,
  funcName: string,
  args: string[],
  expected: any,
  { context, tolerance = DEFAULT_TOLERANCE }: { context: FunctionContext; tolerance?: number },
) => {
  try {
    const func = functionRegistry.get(funcName);
    if (!func) {
      throw new Error(`Function ${funcName} not found in registry`);
    }

    const result = func.handler(args, context);

    // Handle approximate equality for numbers
    const isMatch = result === expected || (typeof result === "number" && typeof expected === "number" && Math.abs(result - expected) < tolerance);

    if (isMatch) {
      passedTests++;
      console.log(`  ✅ ${name}`);
    } else {
      failedTests++;
      const msg = `  ❌ ${name}: Expected ${expected}, got ${result}`;
      console.error(msg);
      failures.push(`[${category}] ${msg}`);
    }
  } catch (e) {
    failedTests++;
    const msg = `  ❌ ${name}: Error - ${e instanceof Error ? e.message : String(e)}`;
    console.error(msg);
    failures.push(`[${category}] ${msg}`);
  }
};

// ============================================================================
// MATHEMATICAL FUNCTIONS TESTS
// ============================================================================
console.log("\n📐 Testing Mathematical Functions");
console.log("─".repeat(50));

const mathContext = createMockContext();

runTest("Math", "ROUND(3.14159, 2)", "ROUND", ["3.14159", "2"], 3.14, { context: mathContext });
runTest("Math", "ROUND(3.5, 0)", "ROUND", ["3.5", "0"], 4, { context: mathContext });
runTest("Math", "ROUNDUP(3.14, 1)", "ROUNDUP", ["3.14", "1"], 3.2, { context: mathContext });
runTest("Math", "ROUNDDOWN(3.99, 0)", "ROUNDDOWN", ["3.99", "0"], 3, { context: mathContext });
runTest("Math", "ABS(-42)", "ABS", ["-42"], 42, { context: mathContext });
runTest("Math", "POWER(2, 3)", "POWER", ["2", "3"], 8, { context: mathContext });
runTest("Math", "SQRT(16)", "SQRT", ["16"], 4, { context: mathContext });
runTest("Math", "MOD(10, 3)", "MOD", ["10", "3"], 1, { context: mathContext });
runTest("Math", "PI()", "PI", [], Math.PI, { context: mathContext });
runTest("Math", "EXP(1)", "EXP", ["1"], Math.E, { context: mathContext, tolerance: 0.00001 });
runTest("Math", "LN(2.718281828)", "LN", ["2.718281828"], 1, { context: mathContext, tolerance: 0.00001 });
runTest("Math", "LOG(100)", "LOG", ["100"], 2, { context: mathContext });
runTest("Math", "LOG(8, 2)", "LOG", ["8", "2"], 3, { context: mathContext });

// ============================================================================
// STATISTICAL FUNCTIONS TESTS
// ============================================================================
console.log("\n📊 Testing Statistical Functions");
console.log("─".repeat(50));

const statContext = createMockContext(
  {},
  {
    "A1:A5": [1, 2, 3, 4, 5],
    "B1:B5": [10, 20, 30, 40, 50],
    "C1:C3": [5, 5, 10],
  },
);

runTest("Stats", "SUM(A1:A5)", "SUM", ["A1:A5"], 15, { context: statContext });
runTest("Stats", "AVERAGE(A1:A5)", "AVERAGE", ["A1:A5"], 3, { context: statContext });
runTest("Stats", "MAX(A1:A5)", "MAX", ["A1:A5"], 5, { context: statContext });
runTest("Stats", "MIN(A1:A5)", "MIN", ["A1:A5"], 1, { context: statContext });
runTest("Stats", "COUNT(A1:A5)", "COUNT", ["A1:A5"], 5, { context: statContext });
runTest("Stats", "MEDIAN(A1:A5)", "MEDIAN", ["A1:A5"], 3, { context: statContext });
runTest("Stats", "MODE(C1:C3)", "MODE", ["C1:C3"], 5, { context: statContext });
runTest("Stats", "COUNTIF(A1:A5, >2)", "COUNTIF", ["A1:A5", ">2"], 3, { context: statContext });
runTest("Stats", "SUMIF(A1:A5, >2)", "SUMIF", ["A1:A5", ">2"], 12, { context: statContext });
runTest("Stats", "AVERAGEIF(A1:A5, >2)", "AVERAGEIF", ["A1:A5", ">2"], 4, { context: statContext });

// ============================================================================
// LOGICAL FUNCTIONS TESTS
// ============================================================================
console.log("\n🔀 Testing Logical Functions");
console.log("─".repeat(50));

const logicContext = createMockContext({ A1: 10, B1: 5, C1: 15 });

runTest("Logic", "IF(10>5, Yes, No)", "IF", ["10>5", '"Yes"', '"No"'], "Yes", { context: logicContext });
runTest("Logic", "IF(3>5, Yes, No)", "IF", ["3>5", '"Yes"', '"No"'], "No", { context: logicContext });
runTest("Logic", "AND(1, 1)", "AND", ["1", "1"], true, { context: logicContext });
runTest("Logic", "AND(1, 0)", "AND", ["1", "0"], false, { context: logicContext });
runTest("Logic", "OR(0, 1)", "OR", ["0", "1"], true, { context: logicContext });
runTest("Logic", "OR(0, 0)", "OR", ["0", "0"], false, { context: logicContext });
runTest("Logic", "NOT(0)", "NOT", ["0"], true, { context: logicContext });
runTest("Logic", "NOT(1)", "NOT", ["1"], false, { context: logicContext });
runTest("Logic", "TRUE()", "TRUE", [], true, { context: logicContext });
runTest("Logic", "FALSE()", "FALSE", [], false, { context: logicContext });
runTest("Logic", 'IFS(A1>20, "High", A1>5, "Medium")', "IFS", ["A1>20", '"High"', "A1>5", '"Medium"'], "Medium", { context: logicContext });

// ============================================================================
// TEXT FUNCTIONS TESTS
// ============================================================================
console.log("\n📝 Testing Text Functions");
console.log("─".repeat(50));

const textContext = createMockContext({ A1: "Hello", B1: "World" });

runTest("Text", 'CONCATENATE("Hello", " ", "World")', "CONCATENATE", ['"Hello"', '" "', '"World"'], "Hello World", { context: textContext });
runTest("Text", 'LEFT("Hello", 2)', "LEFT", ['"Hello"', "2"], "He", { context: textContext });
runTest("Text", 'RIGHT("Hello", 2)', "RIGHT", ['"Hello"', "2"], "lo", { context: textContext });
runTest("Text", 'MID("Hello", 2, 3)', "MID", ['"Hello"', "2", "3"], "ell", { context: textContext });
runTest("Text", 'LEN("Hello")', "LEN", ['"Hello"'], 5, { context: textContext });
runTest("Text", 'UPPER("hello")', "UPPER", ['"hello"'], "HELLO", { context: textContext });
runTest("Text", 'LOWER("HELLO")', "LOWER", ['"HELLO"'], "hello", { context: textContext });
runTest("Text", 'TRIM("  hello  ")', "TRIM", ['"  hello  "'], "hello", { context: textContext });
runTest("Text", 'EXACT("Hello", "Hello")', "EXACT", ['"Hello"', '"Hello"'], true, { context: textContext });
runTest("Text", 'EXACT("Hello", "hello")', "EXACT", ['"Hello"', '"hello"'], false, { context: textContext });

// ============================================================================
// DATE FUNCTIONS TESTS
// ============================================================================
console.log("\n📅 Testing Date Functions");
console.log("─".repeat(50));

const dateContext = createMockContext();

// DATE(2023, 1, 1) should give Excel serial number 44927
runTest("Date", "DATE(2023, 1, 1)", "DATE", ["2023", "1", "1"], 44927, { context: dateContext });
runTest("Date", "DATE(2024, 12, 31)", "DATE", ["2024", "12", "31"], 45657, { context: dateContext });
runTest("Date", "YEAR(44927)", "YEAR", ["44927"], 2023, { context: dateContext });
runTest("Date", "MONTH(44927)", "MONTH", ["44927"], 1, { context: dateContext });
runTest("Date", "DAY(44927)", "DAY", ["44927"], 1, { context: dateContext });
runTest("Date", "TIME(14, 30, 0)", "TIME", ["14", "30", "0"], 0.6041666666666666, { context: dateContext, tolerance: 0.00001 });
runTest("Date", "HOUR(0.5)", "HOUR", ["0.5"], 12, { context: dateContext });
runTest("Date", "MINUTE(0.5)", "MINUTE", ["0.5"], 0, { context: dateContext });

// DATEDIF tests
runTest("Date", 'DATEDIF(44927, 45292, "Y")', "DATEDIF", ["44927", "45292", '"Y"'], 1, { context: dateContext });
runTest("Date", 'DATEDIF(44927, 45292, "M")', "DATEDIF", ["44927", "45292", '"M"'], 12, { context: dateContext });
runTest("Date", 'DATEDIF(44927, 45292, "D")', "DATEDIF", ["44927", "45292", '"D"'], 365, { context: dateContext });

// TODAY and NOW tests (approximate - just check they return numbers)
try {
  const todayFunc = functionRegistry.get("TODAY");
  const nowFunc = functionRegistry.get("NOW");

  if (todayFunc && nowFunc) {
    const todayResult = todayFunc.handler([], dateContext);
    const nowResult = nowFunc.handler([], dateContext);

    if (typeof todayResult === "number" && todayResult > 44000) {
      passedTests++;
      console.log("  ✅ TODAY() returns valid serial number");
    } else {
      failedTests++;
      console.error(`  ❌ TODAY() returned invalid value: ${todayResult}`);
    }

    if (typeof nowResult === "number" && nowResult > 44000) {
      passedTests++;
      console.log("  ✅ NOW() returns valid serial number");
    } else {
      failedTests++;
      console.error(`  ❌ NOW() returned invalid value: ${nowResult}`);
    }
  }
} catch (e) {
  failedTests += 2;
  console.error(`  ❌ TODAY/NOW test error: ${e}`);
}

// ============================================================================
// LOOKUP FUNCTIONS TESTS
// ============================================================================
console.log("\n🔍 Testing Lookup Functions");
console.log("─".repeat(50));

const lookupContext = createMockContext(
  {
    A1: 1,
    B1: "Apple",
    C1: 10,
    A2: 2,
    B2: "Banana",
    C2: 20,
    A3: 3,
    B3: "Cherry",
    C3: 30,
  },
  {
    "A1:A3": [1, 2, 3],
    "B1:B3": ["Apple", "Banana", "Cherry"],
    "C1:C3": [10, 20, 30],
  },
);

runTest("Lookup", "VLOOKUP(2, A1:C3, 2, FALSE)", "VLOOKUP", ["2", "A1:C3", "2", "FALSE"], "Banana", { context: lookupContext });
runTest("Lookup", "VLOOKUP(3, A1:C3, 3, FALSE)", "VLOOKUP", ["3", "A1:C3", "3", "FALSE"], 30, { context: lookupContext });
runTest("Lookup", 'MATCH("Cherry", B1:B3, 0)', "MATCH", ['"Cherry"', "B1:B3", "0"], 3, { context: lookupContext });
runTest("Lookup", "MATCH(2, A1:A3, 0)", "MATCH", ["2", "A1:A3", "0"], 2, { context: lookupContext });
runTest("Lookup", "INDEX(A1:C3, 2, 2)", "INDEX", ["A1:C3", "2", "2"], "Banana", { context: lookupContext });
runTest("Lookup", "INDEX(A1:C3, 3, 3)", "INDEX", ["A1:C3", "3", "3"], 30, { context: lookupContext });
runTest("Lookup", "XLOOKUP(2, A1:A3, B1:B3)", "XLOOKUP", ["2", "A1:A3", "B1:B3"], "Banana", { context: lookupContext });

// ============================================================================
// FINANCIAL FUNCTIONS TESTS
// ============================================================================
console.log("\n💰 Testing Financial Functions");
console.log("─".repeat(50));

const finContext = createMockContext();

// Microsoft's documented examples. The mock evaluator does no arithmetic, so each argument is
// passed already worked out (0.06/12 as 0.005); the old expectations had been computed from
// "0.05/12" read as 0.05.
runTest("Finance", "FV(0.06/12, 10, -200, -500, 1)", "FV", ["0.005", "10", "-200", "-500", "1"], 2581.4, { context: finContext, tolerance: 0.01 });
runTest("Finance", "PV(0.08/12, 12*20, 500)", "PV", [String(0.08 / 12), "240", "500"], -59777.15, { context: finContext, tolerance: 0.01 });
runTest("Finance", "PMT(0.08/12, 10, 10000)", "PMT", [String(0.08 / 12), "10", "10000"], -1037.03, { context: finContext, tolerance: 0.01 });
runTest("Finance", "NPV(0.1, -10000, 3000, 4200, 6800)", "NPV", ["0.1", "-10000", "3000", "4200", "6800"], 1188.44, { context: finContext, tolerance: 0.01 });

// Test IRR with a range
const irrContext = createMockContext({}, { "A1:A5": [-10000, 3000, 4200, 6800, 1000] });
runTest("Finance", "IRR(A1:A5)", "IRR", ["A1:A5"], 0.1911, { context: irrContext, tolerance: 0.01 });

// ============================================================================
// SUMMARY
// ============================================================================
console.log("\n" + "=".repeat(50));
console.log("📋 TEST SUMMARY");
console.log("=".repeat(50));
console.log(`✅ Passed: ${passedTests}`);
console.log(`❌ Failed: ${failedTests}`);
console.log(`📊 Total:  ${passedTests + failedTests}`);
console.log(`✨ Success Rate: ${((passedTests / (passedTests + failedTests)) * 100).toFixed(1)}%`);

if (failedTests > 0) {
  console.log("\n❌ FAILURES:");
  console.log("─".repeat(50));
  failures.forEach((failure) => console.log(failure));
  process.exit(1);
} else {
  console.log("\n🎉 All tests passed!");
  process.exit(0);
}
