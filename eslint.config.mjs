/* The JS half of the gate (node tools/gate.js): the rule set champions-ledger runs, so VS Code's
   SonarQube for IDE shows what blocks a commit. `no-undef` matters most: the page is plain
   scripts sharing window globals, and an undeclared name only throws on the path that hits it. */
import globals from "globals";
import sonarjs from "eslint-plugin-sonarjs";
import unicorn from "eslint-plugin-unicorn";

const sonarRecommended = /** @type {NonNullable<typeof sonarjs.configs>} */ (sonarjs.configs).recommended;

export default [
  { ignores: ["node_modules/**", "src/**", "data/**", "builder/db.js"] },
  sonarRecommended,
  {
    plugins: { unicorn },
    languageOptions: { ecmaVersion: 2024, sourceType: "script", globals: { ...globals.browser } },
    rules: {
      "no-undef": "error",
      "no-redeclare": "error",
      "no-var": "error",
      "prefer-const": "error",
      "unicorn/consistent-function-scoping": "error",
      "unicorn/prefer-array-flat": "error",
      "unicorn/prefer-array-find": ["error", { checkFromLast: true }],
      "unicorn/prefer-string-starts-ends-with": "error",
      "unicorn/no-useless-length-check": "error",
      "sonarjs/todo-tag": "off",
      /* NOT the same in JS: `!(lv > 0)` is true for undefined/NaN, `lv <= 0` is false. The engine
         uses the first form on purpose to skip empty values, so the "fix" would change results. */
      "sonarjs/no-inverted-boolean-check": "off",
      /* Flags one-line compound statements (`if (!v) return; add(...)`) that do what they read. */
      "sonarjs/no-unenclosed-multiline-block": "off",
      /* The sweeps run the page's own scripts in a vm context on purpose (no browser here). */
      "sonarjs/code-eval": "off",
    },
  },
  { files: ["builder/engine.js"], languageOptions: { globals: { ...globals.browser, module: "readonly" } } },
  { files: ["tools/**/*.js"], languageOptions: { sourceType: "commonjs", globals: { ...globals.node } },
    /* The gate runs npx / python / node from PATH on purpose: it is a local developer tool. */
    rules: { "sonarjs/no-os-command-from-path": "off" } },
  { files: ["**/*.mjs"], languageOptions: { sourceType: "module", globals: { ...globals.node } } },
];
