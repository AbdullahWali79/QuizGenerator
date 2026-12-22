// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// Never set ssr.external or resolve.external: the Worker has no runtime module resolution, so
// the build fails. Never add compression (compressPublicAssets, vite-plugin-compression):
// hosting already compresses at the edge.
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { fileURLToPath } from "node:url";
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import type { Plugin } from "vite";

const NEON_CLIENT_MODULE = "@neon/neon-js/supabase";
const NEON_SERVER_STUB = fileURLToPath(
  new URL("./src/integrations/neon/server-stub.ts", import.meta.url),
);

// Outside the browser build, resolve the Neon client to a stub: the package
// generates a random id when it loads, which Cloudflare Workers forbid there.
function neonClientBrowserOnly(): Plugin {
  return {
    name: "neon-client-browser-only",
    enforce: "pre",
    resolveId(source): string | null {
      if (source === NEON_CLIENT_MODULE && this.environment.name !== "client") {
        return NEON_SERVER_STUB;
      }
      return null;
    },
  };
}

export default defineConfig({
  plugins: [neonClientBrowserOnly()],
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});
