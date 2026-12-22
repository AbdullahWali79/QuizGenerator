export type AdminStatusFilter = "all" | "active" | "inactive";

export interface AdminFilter {
  search: string;
  status: AdminStatusFilter;
}

export interface FilterableAdmin {
  email: string;
  display_name: string;
  active: boolean;
}

export const EMPTY_ADMIN_FILTER: AdminFilter = { search: "", status: "all" };

export const ADMIN_STATUS_OPTIONS: ReadonlyArray<{ value: AdminStatusFilter; label: string }> = [
  { value: "all", label: "All admins" },
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
];

export function isAdminStatusFilter(value: string): value is AdminStatusFilter {
  return ADMIN_STATUS_OPTIONS.some((option) => option.value === value);
}

function matchesStatus(admin: FilterableAdmin, status: AdminStatusFilter): boolean {
  if (status === "all") {
    return true;
  }
  return status === "active" ? admin.active : !admin.active;
}

// Search matches the name or the email, ignoring case and extra spaces; every word must match.
function matchesSearch(admin: FilterableAdmin, search: string): boolean {
  const words = search
    .trim()
    .toLowerCase()
    .split(/\s+/u)
    .filter((word) => word !== "");
  if (words.length === 0) {
    return true;
  }
  const haystack = `${admin.display_name} ${admin.email}`.toLowerCase();
  return words.every((word) => haystack.includes(word));
}

export function filterAdmins<T extends FilterableAdmin>(
  admins: ReadonlyArray<T>,
  filter: AdminFilter,
): Array<T> {
  return admins.filter(
    (admin) => matchesStatus(admin, filter.status) && matchesSearch(admin, filter.search),
  );
}

export function isAdminFilterActive(filter: AdminFilter): boolean {
  return filter.search.trim() !== "" || filter.status !== "all";
}

export function normalizeAdminEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidAdminEmail(email: string): boolean {
  return /^\S+@\S+\.\S+$/u.test(email);
}

// Quizzes point at their owner by email only, so an admin who owns quizzes keeps their email and
// cannot be deleted (docs/sql/0014_guard_admin_edit_delete.sql enforces the same). Deactivate instead.
export function canChangeAdminEmail(admin: { quizzes: number }): boolean {
  return admin.quizzes === 0;
}

export function canDeleteAdmin(admin: { quizzes: number }): boolean {
  return admin.quizzes === 0;
}
