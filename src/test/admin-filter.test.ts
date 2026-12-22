import { describe, expect, it } from "vitest";
import {
  EMPTY_ADMIN_FILTER,
  canChangeAdminEmail,
  canDeleteAdmin,
  filterAdmins,
  isAdminFilterActive,
  isAdminStatusFilter,
  isValidAdminEmail,
  normalizeAdminEmail,
} from "@/lib/admin-filter";

const admins = [
  { email: "salmaniqbal@cuivehari.edu.pk", display_name: "Salman Iqbal", active: true },
  { email: "salmaniqbal@ciitvehari.edu.pk", display_name: "Salman Iqbal", active: false },
  { email: "tahir@cuivehari.edu.pk", display_name: "Tahir Rasheed", active: true },
  { email: "nicholia191@gmail.com", display_name: "", active: true },
];

describe("filterAdmins", () => {
  it("returns everything for the empty filter", () => {
    expect(filterAdmins(admins, EMPTY_ADMIN_FILTER)).toHaveLength(4);
  });

  it("filters by active and inactive", () => {
    expect(filterAdmins(admins, { search: "", status: "active" }).map((a) => a.email)).toEqual([
      "salmaniqbal@cuivehari.edu.pk",
      "tahir@cuivehari.edu.pk",
      "nicholia191@gmail.com",
    ]);
    expect(filterAdmins(admins, { search: "", status: "inactive" }).map((a) => a.email)).toEqual([
      "salmaniqbal@ciitvehari.edu.pk",
    ]);
  });

  it("searches name and email, ignoring case and spaces", () => {
    expect(filterAdmins(admins, { search: "  TAHIR ", status: "all" })).toHaveLength(1);
    expect(filterAdmins(admins, { search: "gmail", status: "all" })).toHaveLength(1);
    expect(filterAdmins(admins, { search: "salman ciit", status: "all" }).map((a) => a.email)).toEqual([
      "salmaniqbal@ciitvehari.edu.pk",
    ]);
  });

  it("combines search with status", () => {
    expect(filterAdmins(admins, { search: "salman", status: "active" })).toHaveLength(1);
    expect(filterAdmins(admins, { search: "nobody", status: "all" })).toHaveLength(0);
  });
});

describe("admin filter helpers", () => {
  it("knows when a filter is active", () => {
    expect(isAdminFilterActive(EMPTY_ADMIN_FILTER)).toBe(false);
    expect(isAdminFilterActive({ search: "   ", status: "all" })).toBe(false);
    expect(isAdminFilterActive({ search: "a", status: "all" })).toBe(true);
    expect(isAdminFilterActive({ search: "", status: "inactive" })).toBe(true);
  });

  it("validates status values", () => {
    expect(isAdminStatusFilter("active")).toBe(true);
    expect(isAdminStatusFilter("draft")).toBe(false);
  });

  it("normalizes and validates emails", () => {
    expect(normalizeAdminEmail("  Tahir@CUIVehari.edu.pk ")).toBe("tahir@cuivehari.edu.pk");
    expect(isValidAdminEmail("tahir@cuivehari.edu.pk")).toBe(true);
    expect(isValidAdminEmail("tahir")).toBe(false);
  });

  it("blocks email change and delete while the admin owns quizzes", () => {
    expect(canChangeAdminEmail({ quizzes: 0 })).toBe(true);
    expect(canDeleteAdmin({ quizzes: 0 })).toBe(true);
    expect(canChangeAdminEmail({ quizzes: 2 })).toBe(false);
    expect(canDeleteAdmin({ quizzes: 1 })).toBe(false);
  });
});
