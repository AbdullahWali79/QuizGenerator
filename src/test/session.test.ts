import { describe, expect, it } from "vitest";
import { loadMe } from "@/lib/session";
import type { MeSource } from "@/lib/session";

function source(roles: Array<string>, knownEmail: string, verified = true): MeSource {
  const left = [...roles];
  return {
    user: () => Promise.resolve({ email: "Owner@Example.com", verified }),
    role: () => {
      const role = left.shift();
      return role === undefined ? Promise.reject(new Error("asked too often")) : Promise.resolve(role);
    },
    knownEmail: () => Promise.resolve(knownEmail),
  };
}

describe("loadMe", () => {
  it("returns the super admin role at once", async () => {
    await expect(loadMe(source(["super_admin"], ""))).resolves.toEqual({ email: "Owner@Example.com", role: "super_admin" });
  });

  it("does not accept student while the database does not know the user yet", async () => {
    await expect(loadMe(source(["student"], ""))).rejects.toThrow("not ready");
  });

  it("reads the role again once the database knows the user", async () => {
    await expect(loadMe(source(["student", "super_admin"], "owner@example.com"))).resolves.toMatchObject({ role: "super_admin" });
  });

  it("keeps a real student a student", async () => {
    await expect(loadMe(source(["student", "student"], "owner@example.com"))).resolves.toMatchObject({ role: "student" });
  });

  it("keeps an unverified email a student without retrying", async () => {
    await expect(loadMe(source(["student"], "", false))).resolves.toMatchObject({ role: "student" });
  });
});
