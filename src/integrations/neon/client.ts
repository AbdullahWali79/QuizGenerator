import { createClient } from "@neon/neon-js/supabase";
import type { Database } from "./types";

// Neon project blue-paper-81749094, branch production. Both URLs are public:
// access is guarded by the signed-in user's JWT and the tables' RLS policies,
// never by hiding these addresses.
const NEON_AUTH_URL =
  "https://ep-dry-cherry-bikovxgs.neonauth.c-5.ap-southeast-1.aws.neon.tech/neondb/auth";
const NEON_DATA_API_URL =
  "https://ep-dry-cherry-bikovxgs.apirest.c-5.ap-southeast-1.aws.neon.tech/neondb/rest/v1";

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
