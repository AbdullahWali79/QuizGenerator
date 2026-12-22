import { useQuery } from "@tanstack/react-query";
import type { UseQueryResult } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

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

export function useMe(): UseQueryResult<Me> {
  return useQuery({
    queryKey: ["me"],
    queryFn: async (): Promise<Me> => {
      const { data: userData } = await supabase.auth.getUser();
      const { data, error } = await supabase.rpc("my_role");
      if (error !== null) {
        throw new Error(error.message);
      }
      return { email: userData.user?.email ?? "", role: toRole(data) };
    },
  });
}

export const RETURN_KEY = "quizcui-return-to";
