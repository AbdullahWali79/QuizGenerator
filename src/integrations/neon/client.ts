import { createClient } from "@neon/neon-js/supabase";
import type { Database } from "./types";
import { NEON_AUTH_URL, NEON_DATA_API_URL } from "./urls";

type NeonClient = ReturnType<typeof createClient<Database>>;

let client: NeonClient | null = null;

// Supabase-compatible client: `.auth` is Neon Auth (Managed Better Auth) with
// the supabase-js auth API, and `.from` / `.rpc` go to the Neon Data API with
// the user's token. Created on first use, never at import: the auth client
// starts timers and requests, which Cloudflare Workers refuse in global scope.
export function getNeon(): NeonClient {
  client ??= createClient<Database>({
    auth: { url: NEON_AUTH_URL },
    dataApi: { url: NEON_DATA_API_URL },
  });
  return client;
}
