"use client";

import { Fragment } from "react";
import { Check, LogIn, Minus, ShieldAlert } from "lucide-react";
import type { Role } from "@/types/domain";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { PageHeader } from "@/components/shared/page-header";
import { Panel, PersonAvatar } from "@/components/shared/misc";
import { AppSelect } from "@/components/shared/app-select";
import { useCan, useCurrentUser, useDbState } from "@/hooks/use-app";
import { useCommand } from "@/hooks/use-command";
import { useSession } from "@/stores/session-store";
import { PERMISSION_GROUPS, ROLE_PERMISSIONS } from "@/lib/permissions";
import { ROLE_LABELS, toOptions } from "@/lib/labels";
import { setUserActive, setUserRole } from "@/lib/domain/masterdata";
import { fmtDate } from "@/lib/dates";

const ROLES = Object.keys(ROLE_LABELS) as Role[];

export function UsersPage() {
  const db = useDbState();
  const can = useCan();
  const me = useCurrentUser();
  const signIn = useSession((s) => s.signIn);
  const manage = can("users.manage");
  const role = useCommand((d, ctx, i: { id: string; role: Role }) => setUserRole(d, ctx, i.id, i.role), { rpc: "set_user_role", success: "Role updated" });
  const active = useCommand((d, ctx, i: { id: string; active: boolean }) => setUserActive(d, ctx, i.id, i.active), { rpc: "set_user_active", success: "User updated" });

  return (
    <div className="space-y-6">
      <PageHeader title="Users & permissions" description="Demo accounts, role assignment and the role–permission matrix." />
      <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100">
        <ShieldAlert className="mt-0.5 size-5 shrink-0" />
        <div>
          <p className="font-semibold">Frontend-only demo permissions — not a security control.</p>
          <p className="mt-0.5 text-amber-800 dark:text-amber-200/80">
            Role checks here only hide or disable UI. In production, authentication runs on Supabase Auth and every read and write is enforced in PostgreSQL by row-level security policies and SECURITY DEFINER functions (see <code>supabase/migrations/0002_rls.sql</code>).
          </p>
        </div>
      </div>
      <Panel title="Demo users" description="Password for all demo accounts: demo1234" bodyClassName="p-0">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
            <tr><th className="px-4 py-2 font-medium">User</th><th className="px-4 py-2 font-medium">Role</th><th className="px-4 py-2 font-medium">Linked employee</th><th className="px-4 py-2 font-medium">Created</th><th className="px-4 py-2 font-medium">Active</th><th /></tr>
          </thead>
          <tbody>
            {db.users.map((u) => (
              <tr key={u.id} className="border-t">
                <td className="px-4 py-2"><div className="flex items-center gap-2.5"><PersonAvatar name={u.name} size={30} /><div><p className="font-medium">{u.name}{u.id === me?.id && <span className="ml-1.5 text-xs text-emerald-600">(you)</span>}</p><p className="text-xs text-muted-foreground">{u.email}</p></div></div></td>
                <td className="px-4 py-2">{manage ? <AppSelect size="sm" className="w-52" aria-label={`Role of ${u.name}`} value={u.role} onChange={(r) => role.mutate({ id: u.id, role: r as Role })} options={toOptions(ROLE_LABELS)} /> : ROLE_LABELS[u.role]}</td>
                <td className="px-4 py-2 text-muted-foreground">{db.employees.find((e) => e.id === u.employeeId)?.name ?? "—"}</td>
                <td className="px-4 py-2 text-muted-foreground">{fmtDate(u.createdAt)}</td>
                <td className="px-4 py-2"><Switch checked={u.active} disabled={!manage} onCheckedChange={(v) => active.mutate({ id: u.id, active: v })} aria-label={`${u.name} active`} /></td>
                <td className="px-4 py-2 text-right">{u.id !== me?.id && u.active && <Button size="xs" variant="outline" onClick={() => signIn(u.id)}><LogIn /> Switch to</Button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
      <Panel title="Role permission matrix" bodyClassName="p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-muted/40 text-muted-foreground">
              <tr>
                <th className="sticky left-0 bg-muted px-4 py-2 text-left font-medium">Permission</th>
                {ROLES.map((r) => <th key={r} className="px-2 py-2 text-center font-medium whitespace-nowrap">{ROLE_LABELS[r].replace(" Representative", " Rep").replace("Administrator", "Admin")}</th>)}
              </tr>
            </thead>
            <tbody>
              {PERMISSION_GROUPS.map((g) => (
                <Fragment key={g.label}>
                  <tr className="border-t bg-muted/20"><td colSpan={ROLES.length + 1} className="px-4 py-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{g.label}</td></tr>
                  {g.items.map((p) => (
                    <tr key={p.key} className="border-t">
                      <td className="sticky left-0 bg-card px-4 py-1.5">{p.label}</td>
                      {ROLES.map((r) => (
                        <td key={r} className="px-2 py-1.5 text-center">{ROLE_PERMISSIONS[r].has(p.key) ? <Check className="mx-auto size-3.5 text-emerald-600" aria-label="Allowed" /> : <Minus className="mx-auto size-3.5 text-muted-foreground/40" aria-label="Not allowed" />}</td>
                      ))}
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
