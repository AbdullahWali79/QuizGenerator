import type { Plugin } from "@oxlint/plugins";

import { noModuleMockingRule } from "./rules/no-module-mocking.ts";
import { noRuntimeTypeofRule } from "./rules/no-runtime-typeof.ts";
import { noForbiddenTermInSymbolNamesRule } from "./rules/no-shape-in-symbol-names.ts";
import { noUnknownParametersRule } from "./rules/no-unknown-parameters.ts";

/**
 * The anti-slop rules that `@cloudflare/oxlint-config` does not carry. The rest of anti-slop reaches the config through
 * its `quality` plugin.
 */
export default {
  meta: { name: "anti-slop" },
  rules: {
    "no-module-mocking": noModuleMockingRule,
    "no-runtime-typeof": noRuntimeTypeofRule,
    "no-shape-in-symbol-names": noForbiddenTermInSymbolNamesRule,
    "no-unknown-parameters": noUnknownParametersRule,
  },
} satisfies Plugin;
