import { useQuery } from "@tanstack/react-query";
import type { UseQueryResult } from "@tanstack/react-query";
import { getNeon } from "@/integrations/neon/client";

export type Role = "super_admin" | "admin" | "inactive_admin" | "student";

export interface Me {
  email: string;
  role: Role;
}

function toRole(value: string): Role {
  if (value === "super_admin" || value === "admin" || value === "inactive_admin") {
    return value;
  }
  return "student";
}

export interface MeSource {
  user: () => Promise<{ email: string; verified: boolean }>;
  role: () => Promise<string>;
  knownEmail: () => Promise<string>;
}

const neonSource: MeSource = {
  user: async () => {
    const { data } = await getNeon().auth.getUser();
    return { email: data.user?.email ?? "", verified: data.user?.email_confirmed_at !== undefined };
  },
  role: async () => {
    const { data, error } = await getNeon().rpc("my_role");
    if (error !== null) {
      throw new Error(error.message);
    }
    return data;
  },
  knownEmail: async () => {
    const { data, error } = await getNeon().rpc("current_email");
    if (error !== null) {
      throw new Error(error.message);
    }
    return data;
  },
};

// `my_role` says "student" for anyone the database does not recognise, which
// showed the super admin the student page first. So "student" is trusted only
// once the database knows this user's email; until then this throws and useMe
// tries again while the page says Loading.
export async function loadMe(source: MeSource): Promise<Me> {
  const { email, verified } = await source.user();
  const role = toRole(await source.role());
  // An unverified email never counts in the database, so it stays a student.
  if (role !== "student" || !verified) {
    return { email, role };
  }
  if ((await source.knownEmail()) !== email.toLowerCase()) {
    throw new Error("Your sign-in is not ready yet.");
  }
  return { email, role: toRole(await source.role()) };
}

export function useMe(): UseQueryResult<Me> {
  return useQuery({
    queryKey: ["me"],
    queryFn: () => loadMe(neonSource),
    retry: 5,
    retryDelay: (attempt) => Math.min(300 * 2 ** attempt, 3000),
  });
}

export const RETURN_KEY = "quizcui-return-to";
