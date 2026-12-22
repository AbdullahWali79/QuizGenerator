import { useState } from "react";
import type { ReactElement } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Pencil, Search, Trash2, X } from "lucide-react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import {
  ADMIN_STATUS_OPTIONS,
  EMPTY_ADMIN_FILTER,
  canChangeAdminEmail,
  canDeleteAdmin,
  isAdminFilterActive,
  isAdminStatusFilter,
  isValidAdminEmail,
  normalizeAdminEmail,
} from "@/lib/admin-filter";
import type { AdminFilter } from "@/lib/admin-filter";

export interface AdminRow {
  email: string;
  display_name: string;
  active: boolean;
  quizzes: number;
}

const OWNS_QUIZZES_MESSAGE =
  "This admin still owns quizzes. Deactivate them instead, so their quizzes and student results stay linked.";

function adminWriteError(message: string): Error {
  if (message.includes("still owns quizzes")) {
    return new Error(OWNS_QUIZZES_MESSAGE);
  }
  return new Error(message);
}

export function AdminFilterBar({
  filter,
  onChange,
  shown,
  total,
}: {
  filter: AdminFilter;
  onChange: (next: AdminFilter) => void;
  shown: number;
  total: number;
}): ReactElement {
  const active = isAdminFilterActive(filter);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[12rem] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="Search admins"
            className="pl-8"
            placeholder="Search by name or email"
            value={filter.search}
            onChange={(e) => {
              onChange({ ...filter, search: e.target.value });
            }}
          />
        </div>
        <Select
          value={filter.status}
          onValueChange={(value) => {
            if (isAdminStatusFilter(value)) {
              onChange({ ...filter, status: value });
            }
          }}
        >
          <SelectTrigger className="w-40" aria-label="Filter by active status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ADMIN_STATUS_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {active ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              onChange(EMPTY_ADMIN_FILTER);
            }}
          >
            <X className="size-4" /> Clear
          </Button>
        ) : null}
      </div>
      {active ? (
        <p className="text-xs text-muted-foreground">
          Showing {shown} of {total} admins
        </p>
      ) : null}
    </div>
  );
}

async function saveAdmin(admin: AdminRow, name: string, email: string): Promise<void> {
  const cleanEmail = normalizeAdminEmail(email);
  const emailChanged = cleanEmail !== admin.email;
  if (emailChanged && !canChangeAdminEmail(admin)) {
    throw new Error(OWNS_QUIZZES_MESSAGE);
  }
  if (emailChanged && !isValidAdminEmail(cleanEmail)) {
    throw new Error("Enter a valid email address");
  }
  const { data, error } = await supabase
    .from("admins")
    .update({ display_name: name.trim(), email: cleanEmail })
    .eq("email", admin.email)
    .select("email");
  if (error !== null) {
    throw error.code === "23505" ? new Error("Another admin already uses this email") : adminWriteError(error.message);
  }
  if (data.length === 0) {
    throw new Error("The admin could not be updated. Reload the page and try again.");
  }
}

export function EditAdminButton({ admin }: { admin: AdminRow }): ReactElement {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(admin.display_name);
  const [email, setEmail] = useState(admin.email);
  const emailLocked = !canChangeAdminEmail(admin);
  const save = useMutation({
    mutationFn: () => saveAdmin(admin, name, email),
    onSuccess: () => {
      toast.success("Admin updated");
      setOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["admins"] });
    },
    onError: (e) => {
      toast.error(e.message);
    },
  });
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        aria-label={`Edit ${admin.email}`}
        onClick={() => {
          setName(admin.display_name);
          setEmail(admin.email);
          setOpen(true);
        }}
      >
        <Pencil className="size-4" />
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!save.isPending) {
            setOpen(next);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit admin</DialogTitle>
            <DialogDescription className="break-all">{admin.email}</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate();
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="edit-admin-name">Name</Label>
              <Input
                id="edit-admin-name"
                placeholder="Name (optional)"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                }}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-admin-email">Email</Label>
              <Input
                id="edit-admin-email"
                type="email"
                value={email}
                disabled={emailLocked}
                onChange={(e) => {
                  setEmail(e.target.value);
                }}
              />
              <p className="text-xs text-muted-foreground">
                {emailLocked
                  ? `The email cannot change: ${admin.quizzes} quiz${admin.quizzes === 1 ? " is" : "zes are"} linked to it. To move to a new email, add a new admin and deactivate this one.`
                  : "The admin signs in with this Google account email."}
              </p>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={save.isPending}
                onClick={() => {
                  setOpen(false);
                }}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={save.isPending}>
                {save.isPending ? "Saving..." : "Save"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

async function deleteAdmin(admin: AdminRow): Promise<void> {
  if (!canDeleteAdmin(admin)) {
    throw new Error(OWNS_QUIZZES_MESSAGE);
  }
  const { data, error } = await supabase.from("admins").delete().eq("email", admin.email).select("email");
  if (error !== null) {
    throw adminWriteError(error.message);
  }
  if (data.length === 0) {
    throw new Error("The admin could not be deleted. Reload the page and try again.");
  }
}

export function DeleteAdminButton({ admin }: { admin: AdminRow }): ReactElement {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const allowed = canDeleteAdmin(admin);
  const remove = useMutation({
    mutationFn: () => deleteAdmin(admin),
    onSuccess: () => {
      toast.success(`${admin.email} was removed`);
      setOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["admins"] });
    },
    onError: (e) => {
      toast.error(e.message);
    },
  });
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        className="text-destructive"
        aria-label={`Delete ${admin.email}`}
        onClick={() => {
          setOpen(true);
        }}
      >
        <Trash2 className="size-4" />
      </Button>
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          if (!remove.isPending) {
            setOpen(next);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="break-all">
              {allowed ? `Delete ${admin.email}?` : `${admin.email} cannot be deleted`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {allowed
                ? "This admin owns no quizzes. They lose admin access right away and can be added again later."
                : `This admin owns ${admin.quizzes} quiz${admin.quizzes === 1 ? "" : "zes"} with student results. Deleting them would leave that history without an owner. Turn off the Active switch instead: they can no longer sign in as admin, and all results stay.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>{allowed ? "Cancel" : "Close"}</AlertDialogCancel>
            {allowed ? (
              <Button
                variant="destructive"
                disabled={remove.isPending}
                onClick={() => {
                  remove.mutate();
                }}
              >
                <Trash2 className="size-4" /> {remove.isPending ? "Deleting..." : "Delete admin"}
              </Button>
            ) : null}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
