import eslint from "@eslint/js";
import tseslint from "@typescript-eslint/eslint-plugin";
import tsparser from "@typescript-eslint/parser";
import globals from "globals";

export default [
  eslint.configs.recommended,
  {
    files: ["**/*.ts"],
    languageOptions: {
      parser: tsparser,
      parserOptions: {
        ecmaVersion: "latest",
        sourceType: "module",
        project: ["./tsconfig.eslint.json"],
        tsconfigRootDir: import.meta.dirname,
      },
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    plugins: {
      "@typescript-eslint": tseslint,
    },
    rules: {
      ...tseslint.configs.strict.rules,
      // One declaration per statement: TypeDoc gives every name in `export const A = 1, B = 2` the one comment above it.
      "one-var": ["error", "never"],
      // consistent-type-assertions, which stops `as`, is only in stylistic
      ...tseslint.configs.stylistic.rules,
      "preserve-caught-error": "warn",
      "no-useless-assignment": "warn",
      "no-useless-escape": "off",
      // TypeScript reports undefined names itself; this rule misreads type-only references
      "no-undef": "off",
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/ban-ts-comment": "error",
      "@typescript-eslint/no-non-null-assertion": "warn",
      "@typescript-eslint/consistent-type-assertions": ["warn", { assertionStyle: "never" }],
      "@typescript-eslint/no-floating-promises": [
        "error",
        // node:test's describe/it return a promise the runner itself awaits
        { allowForKnownSafeCalls: [{ from: "package", package: "node:test", name: ["describe", "it"] }] },
      ],
      "@typescript-eslint/no-misused-promises": "error",
      "@typescript-eslint/await-thenable": "error",
      "@typescript-eslint/no-base-to-string": "error",
      // warn while existing code still breaks them
      "@typescript-eslint/array-type": "warn",
      "@typescript-eslint/no-inferrable-types": "warn",
    },
  },
  {
    ignores: ["dist/**", "node_modules/**"],
  },
  {
    // Added by ever-better. Flat config is an array and later entries win, so this
    // block overrides whatever came before it. Everything above is untouched.
    rules: {
      "max-lines-per-function": ["error", { max: 60, skipBlankLines: true, skipComments: true }],
      "max-lines": ["error", { max: 600, skipBlankLines: true, skipComments: true }],
      "no-var": "error",
      "prefer-const": "error",
      complexity: ["error", 20],
      "max-depth": ["error", 4],
      "max-params": ["error", 6],
    },
  },
];
