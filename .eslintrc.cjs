/* Minimal ESLint 8 config for Node 18 CommonJS:
 * - Errors on syntax issues, undefined variables, redeclarations, duplicate keys.
 * - Warns (non-blocking) on unused variables so CI stays meaningful without false blockers.
 */
module.exports = {
  root: true,
  env: {
    node: true,
    es2022: true,
  },
  globals: {
    PhusionPassenger: "readonly",
  },
  parserOptions: {
    ecmaVersion: 2022,
    sourceType: "script",
  },
  ignorePatterns: [
    "node_modules/**",
    "backend/node_modules/**",
    "frontend/**",
    "backend/public/**",
    "backend/scripts/load-test-k6.js",
    "ai-service/**",
    "deploy/**",
    "docs/**",
  ],
  rules: {
    "no-undef": "error",
    "no-redeclare": "error",
    "no-dupe-keys": "error",
    "no-unreachable": "error",
    "no-unused-vars": [
      "warn",
      {
        argsIgnorePattern: "^_",
        varsIgnorePattern: "^_",
        caughtErrorsIgnorePattern: "^_",
      },
    ],
  },
};
