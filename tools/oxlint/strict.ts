import type { DummyRuleMap, OxlintConfig } from "oxlint";

import cloudflare from "@cloudflare/oxlint-config";
import { fileURLToPath } from "node:url";

/**
 * oxlint's pedantic rules that @cloudflare/oxlint-config leaves off, for the plugins below, as of oxlint 1.94.
 *
 * Rules are named, not enabled by category, because a tree adopts this config with an override, and an override
 * takes no `categories` (DX-2173). Named rules also keep an oxlint upgrade from turning new rules on.
 */
const PEDANTIC = [
  "accessor-pairs",
  "jsdoc/require-param",
  "jsdoc/require-param-description",
  "jsdoc/require-param-name",
  "jsdoc/require-returns",
  "jsdoc/require-returns-description",
  "max-depth",
  "max-nested-callbacks",
  "no-constructor-return",
  "no-else-return",
  "no-inline-comments",
  "no-inner-declarations",
  "no-lonely-if",
  "no-loop-func",
  "no-negated-condition",
  "no-object-constructor",
  "no-useless-return",
  "oxc/branches-sharing-code",
  "radix",
  "require-await",
  "require-unicode-regexp",
  "sort-vars",
  "symbol-description",
  "typescript/ban-types",
  "typescript/no-confusing-void-expression",
  "typescript/no-deprecated",
  "typescript/no-mixed-enums",
  "typescript/prefer-enum-initializers",
  "typescript/prefer-includes",
  "typescript/prefer-nullish-coalescing",
  "typescript/prefer-promise-reject-errors",
  "typescript/prefer-readonly-parameter-types",
  "typescript/prefer-ts-expect-error",
  "typescript/related-getter-setter-pairs",
  "typescript/require-await",
  "typescript/restrict-plus-operands",
  "typescript/strict-boolean-expressions",
  "typescript/strict-void-return",
  "unicorn/consistent-assert",
  "unicorn/escape-case",
  "unicorn/explicit-length-check",
  "unicorn/new-for-builtins",
  "unicorn/no-array-callback-reference",
  "unicorn/no-immediate-mutation",
  "unicorn/no-instanceof-array",
  "unicorn/no-lonely-if",
  "unicorn/no-negated-condition",
  "unicorn/no-negation-in-equality-check",
  "unicorn/no-new-buffer",
  "unicorn/no-object-as-default-parameter",
  "unicorn/no-static-only-class",
  "unicorn/no-this-assignment",
  "unicorn/no-unnecessary-array-flat-depth",
  "unicorn/no-unnecessary-array-splice-count",
  "unicorn/no-unreadable-iife",
  "unicorn/no-useless-switch-case",
  "unicorn/no-useless-undefined",
  "unicorn/prefer-array-flat",
  "unicorn/prefer-blob-reading-methods",
  "unicorn/prefer-code-point",
  "unicorn/prefer-date-now",
  "unicorn/prefer-dom-node-dataset",
  "unicorn/prefer-dom-node-remove",
  "unicorn/prefer-event-target",
  "unicorn/prefer-math-min-max",
  "unicorn/prefer-math-trunc",
  "unicorn/prefer-number-coercion",
  "unicorn/prefer-prototype-methods",
  "unicorn/prefer-query-selector",
  "unicorn/prefer-regexp-test",
  "unicorn/prefer-type-error",
  "unicorn/require-number-to-fixed-digits-argument",
];

/** oxlint's suspicious rules that @cloudflare/oxlint-config leaves off, as of oxlint 1.94. */
const SUSPICIOUS = [
  "block-scoped-var",
  "import/no-absolute-path",
  "import/no-empty-named-blocks",
  "import/no-named-as-default",
  "import/no-named-as-default-member",
  "import/no-unassigned-import",
  "no-extend-native",
  "no-new",
  "no-shadow",
  "no-underscore-dangle",
  "no-unmodified-loop-condition",
  "no-unneeded-ternary",
  "no-useless-concat",
  "no-useless-constructor",
  "node/no-exports-assign",
  "oxc/no-async-endpoint-handlers",
  "oxc/no-this-in-exported-function",
  "promise/always-return",
  "promise/no-promise-in-callback",
  "typescript/consistent-return",
  "typescript/no-extraneous-class",
  "typescript/no-generated-empty-object-type",
  "typescript/no-unnecessary-boolean-literal-compare",
  "typescript/no-unnecessary-template-expression",
  "typescript/no-unnecessary-type-arguments",
  "typescript/no-unnecessary-type-conversion",
  "typescript/no-unnecessary-type-parameters",
  "typescript/no-unsafe-enum-assignment",
  "typescript/no-unsafe-enum-comparison",
  "unicorn/no-accessor-recursion",
  "unicorn/no-array-reverse",
  "unicorn/no-array-sort",
  "unicorn/no-confusing-array-with",
  "unicorn/no-instanceof-builtins",
  "unicorn/no-useless-error-capture-stack-trace",
  "unicorn/prefer-add-event-listener",
  "unicorn/require-module-specifiers",
  "unicorn/require-post-message-target-origin",
];

/** oxlint's perf rules that @cloudflare/oxlint-config leaves off, as of oxlint 1.94. */
const PERF = ["no-await-in-loop", "no-useless-call", "oxc/no-map-spread", "unicorn/prefer-array-find"];

/** Restriction rules this config adds. The category as a whole contradicts itself, so it is not enabled. */
const RESTRICTION = [
  "import/no-cycle",
  "no-param-reassign",
  "no-sequences",
  "oxc/no-barrel-file",
  "typescript/explicit-module-boundary-types",
  "typescript/no-dynamic-delete",
  "typescript/no-invalid-void-type",
];

/**
 * Rules this config turns off, configures or adds beyond the lists above, with the reason where it is not given inline.
 *
 * - `max-lines`, `max-lines-per-function`, `max-classes-per-file`, `import/max-dependencies`: size is not a reason to
 *   split a module; unrelated reasons to change are. A barrel file, the way to meet
 *   `max-dependencies`, is banned by `oxc/no-barrel-file`.
 * - `typescript/promise-function-async`: its fix makes a function `async` that never awaits, which `require-await`
 *   reports.
 */
const ADJUSTED: DummyRuleMap = {
  "import/no-duplicates": "error",
  // Cloudflare's setting skips a needless `return await` outside a try; in-try-catch reports it as well.
  "@typescript-eslint/return-await": ["error", "in-try-catch"],
  "no-unused-vars": [
    "error",
    {
      argsIgnorePattern: "^_",
      caughtErrors: "all",
      caughtErrorsIgnorePattern: "^_",
      destructuredArrayIgnorePattern: "^_",
      fix: { imports: "safe-fix", variables: "off" },
      ignoreRestSiblings: true,
      varsIgnorePattern: "^_",
    },
  ],
  "typescript/switch-exhaustiveness-check": ["error", { requireDefaultForNonUnion: true }],
  "typescript/consistent-type-assertions": ["error", { assertionStyle: "never" }],
  "no-underscore-dangle": ["error", { allow: ["_tag"] }],
  "typescript/prefer-readonly-parameter-types": [
    "error",
    {
      ignoreInferredTypes: true,
      treatMethodsAsReadonly: true,
      allow: [
        {
          from: "lib",
          name: [
            "URL",
            "Request",
            "Response",
            "Headers",
            "AbortSignal",
            "ReadableStream",
            "Error",
            "RegExp",
            "Date",
            "Uint8Array",
            "ArrayBuffer",
          ],
        },
        {
          from: "package",
          package: "@types/node",
          name: [
            "Buffer",
            "ChildProcess",
            "Readable",
            "Writable",
            "Duplex",
            "Transform",
            "Server",
            "Socket",
            "IncomingMessage",
            "ServerResponse",
            "Stats",
            "Dirent",
            "EventEmitter",
            "Process",
            "Timeout",
            "AbortSignal",
            "RequestInit",
            "TestContext",
            "SuiteContext",
          ],
        },
      ],
    },
  ],
};

/** The anti-slop rules @cloudflare/oxlint-config does not carry (tools/oxlint/anti-slop). */
const ANTI_SLOP: DummyRuleMap = {
  "anti-slop/no-module-mocking": "error",
  "anti-slop/no-runtime-typeof": ["error", { allowInTypeGuards: true }],
  "anti-slop/no-shape-in-symbol-names": "error",
  "anti-slop/no-unknown-parameters": "error",
};

const TYPESCRIPT_FILE = /\*\*\/\*\.(?:ts|\{ts)/;
const TEST_FILE = /test|spec|__tests__/;

/** React, JSX and Vitest rules: framework rules belong in a config for that framework, added on top of this one. */
const NOT_APPLICABLE = /^(?:react|jsx-a11y|vitest)\/|^@nkzw\/require-use-effect-arguments$/;

/**
 * The strictest rule set for a TypeScript tree: every rule of @cloudflare/oxlint-config for TypeScript, test files
 * included, plus the anti-slop rules it lacks, oxlint's pedantic, suspicious and perf categories, and the restriction
 * rules above.
 */
const RULES: DummyRuleMap = {
  ...Object.fromEntries(PEDANTIC.map((rule) => [rule, "error"])),
  ...Object.fromEntries(SUSPICIOUS.map((rule) => [rule, "error"])),
  ...Object.fromEntries(PERF.map((rule) => [rule, "error"])),
  ...Object.fromEntries(RESTRICTION.map((rule) => [rule, "error"])),
  ...Object.fromEntries(
    [
      ...Object.entries(cloudflare.rules ?? {}),
      ...(cloudflare.overrides ?? [])
        .filter(
          ({ files }) =>
            files.some((glob) => TYPESCRIPT_FILE.test(glob)) && !files.some((glob) => TEST_FILE.test(glob)),
        )
        .flatMap(({ rules }) => Object.entries(rules ?? {})),
    ].filter(([rule]) => !NOT_APPLICABLE.test(rule)),
  ),
  ...ANTI_SLOP,
  ...ADJUSTED,
  "no-restricted-globals": [
    "error",
    { name: "Reflect", message: "Use typed property access, or parse the value first." },
  ],
};

/** The strict rule set as a shared config: extend it, or spread it into an override to scope it to a tree. */
export default {
  plugins: ["eslint", "import", "jsdoc", "node", "oxc", "promise", "typescript", "unicorn"],
  jsPlugins: [
    ...(cloudflare.jsPlugins ?? []),
    { name: "anti-slop", specifier: fileURLToPath(import.meta.resolve("./anti-slop/index.ts")) },
  ],
  rules: RULES,
} satisfies OxlintConfig;
