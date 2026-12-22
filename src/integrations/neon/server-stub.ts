// Server-build stand-in for "@neon/neon-js/supabase" (see vite.config.ts).
// The real package calls crypto.randomUUID() when it loads, which Cloudflare
// Workers refuse outside a request handler, so the Worker fails on every
// request. Server rendering never needs the Neon client: signed-in routes use
// `ssr: false` and other pages only call it from effects in the browser.
export function createClient(): never {
  throw new Error("The Neon client runs in the browser only.");
}
