"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Info, Lock, Mail, MapPinned, ShieldCheck, Truck, Warehouse } from "lucide-react";
import { DataGate } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/shared/form-field";
import { useDbStore } from "@/stores/db-store";
import { useSession } from "@/stores/session-store";
import { ROLE_LABELS } from "@/lib/labels";

const DEMO_PASSWORD = "demo1234";

function LoginForm() {
  const users = useDbStore((s) => s.db!.users);
  const signIn = useSession((s) => s.signIn);
  const router = useRouter();
  const [email, setEmail] = useState("admin@pyrex.demo");
  const [password, setPassword] = useState(DEMO_PASSWORD);
  const [error, setError] = useState<string>();

  const login = (userEmail: string, pwd: string) => {
    const user = users.find((u) => u.email.toLowerCase() === userEmail.trim().toLowerCase());
    if (!user || pwd !== DEMO_PASSWORD) {
      setError("Invalid demo credentials. Use any account below with password demo1234.");
      return;
    }
    signIn(user.id);
    router.push(user.role === "sales_rep" || user.role === "driver" ? "/fleet/live" : "/dashboard");
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden overflow-hidden bg-[#0F172A] p-12 text-white lg:flex lg:flex-col">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl bg-emerald-500 shadow-lg shadow-emerald-500/30">
            <Truck className="size-5" />
          </span>
          <div>
            <p className="font-semibold">Pyrex Distribution Pro</p>
            <p className="text-xs text-emerald-400">Foodstuff distribution platform</p>
          </div>
        </div>
        <div className="mt-auto max-w-lg">
          <h1 className="text-3xl leading-tight font-semibold tracking-tight">From spreadsheets to one live view of vans, stock, customers and cash.</h1>
          <ul className="mt-8 grid gap-4 text-sm text-slate-300">
            <li className="flex gap-3">
              <MapPinned className="mt-0.5 size-4 shrink-0 text-emerald-400" /> Live fleet tracking with route progress and customer visits (simulated in this demo).
            </li>
            <li className="flex gap-3">
              <Warehouse className="mt-0.5 size-4 shrink-0 text-emerald-400" /> Warehouse and van inventory with batch, expiry and FEFO control.
            </li>
            <li className="flex gap-3">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-400" /> Orders, invoices, collections and end-of-day settlements reconciled in one ledger.
            </li>
          </ul>
        </div>
        <div aria-hidden className="pointer-events-none absolute -right-32 -bottom-32 size-[28rem] rounded-full border border-emerald-500/20" />
        <div aria-hidden className="pointer-events-none absolute -right-16 -bottom-16 size-[20rem] rounded-full border border-emerald-500/30" />
      </div>
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-md">
          <h2 className="text-xl font-semibold tracking-tight">Sign in</h2>
          <p className="mt-1 text-sm text-muted-foreground">Demo workspace — data is stored only in this browser.</p>
          <form
            className="mt-6 grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              login(email, password);
            }}
          >
            <Field label="Email" htmlFor="email">
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input id="email" type="email" autoComplete="username" className="h-9 pl-8" value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
            </Field>
            <Field label="Password" htmlFor="password" error={error}>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input id="password" type="password" autoComplete="current-password" className="h-9 pl-8" value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
            </Field>
            <Button type="submit" size="lg" className="h-9 bg-emerald-600 text-white hover:bg-emerald-700">
              Sign in <ArrowRight />
            </Button>
          </form>

          <div className="mt-8">
            <p className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Demo accounts · password demo1234</p>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {users.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => login(u.email, DEMO_PASSWORD)}
                  className="rounded-lg border bg-card px-3 py-2 text-left transition-colors hover:border-emerald-400 hover:bg-emerald-50/50 dark:hover:bg-emerald-500/5"
                >
                  <span className="block text-xs font-semibold">{ROLE_LABELS[u.role]}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">{u.email}</span>
                </button>
              ))}
            </div>
          </div>
          <p className="mt-6 flex gap-2 rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground">
            <Info className="mt-0.5 size-3.5 shrink-0" />
            Demo authentication and role permissions run in the browser only and are not security controls. Production uses Supabase Auth with Postgres row-level security.
          </p>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <DataGate>
      <LoginForm />
    </DataGate>
  );
}
