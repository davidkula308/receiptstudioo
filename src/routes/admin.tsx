import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, Check, Copy, KeyRound, LogOut } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { AdminTemplates } from "@/components/AdminTemplates";
import { AppHeader } from "@/components/AppHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { licenseStatus, maskKey, type LicenseStatus, type Validity } from "@/lib/license-rules";
import {
  adminChangeCodeFn,
  adminCreateLicenseFn,
  adminLicenseActionFn,
  adminListLicensesFn,
  adminLoginFn,
  adminLogoutFn,
} from "@/lib/licensing.functions";

const title = "Admin Panel – Receipt Studio";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [
      { title },
      { name: "description", content: "License, customer and template management for Receipt Studio." },
      { property: "og:title", content: title },
      { property: "og:description", content: "License, customer and template management for Receipt Studio." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AdminPage,
});

const TOKEN_KEY = "rs-admin-session";
const VALIDITY_LABELS: Record<string, string> = {
  "30_days": "30 days",
  "1_year": "1 year",
  lifetime: "Lifetime",
  custom: "Custom",
};
const STATUS: Record<LicenseStatus, { label: string; className: string }> = {
  active: { label: "Active", className: "bg-secondary text-secondary-foreground" },
  not_activated: { label: "Not activated", className: "bg-muted text-muted-foreground" },
  expired: { label: "Expired", className: "bg-destructive/10 text-destructive" },
  revoked: { label: "Revoked", className: "bg-destructive/10 text-destructive" },
};
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString() : "Never");
const selectClass = "h-9 rounded-md border border-input bg-background px-2 text-sm";

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border bg-card p-5 shadow-panel sm:p-6">
      <h2 className="mb-4 text-base font-semibold tracking-tight">{title}</h2>
      {children}
    </section>
  );
}

function AdminPage() {
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setToken(sessionStorage.getItem(TOKEN_KEY));
    setReady(true);
  }, []);

  const signIn = (t: string) => {
    sessionStorage.setItem(TOKEN_KEY, t);
    setToken(t);
  };
  const signOut = () => {
    sessionStorage.removeItem(TOKEN_KEY);
    setToken(null);
  };

  return (
    <div className="min-h-screen bg-background">
      <AppHeader subtitle="Admin Panel" />
      <main className="mx-auto max-w-[1280px] space-y-4 px-4 py-6 sm:px-6">
        <Button variant="ghost" size="sm" asChild>
          <Link to="/settings">
            <ArrowLeft /> Back to settings
          </Link>
        </Button>
        {!ready ? null : token ? <Dashboard token={token} onSignOut={signOut} /> : <Login onSignIn={signIn} />}
      </main>
    </div>
  );
}

function Login({ onSignIn }: { onSignIn: (token: string) => void }) {
  const login = useServerFn(adminLoginFn);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const m = useMutation({
    mutationFn: (credentials: { code: string; password: string }) => login({ data: credentials }),
    onSuccess: (res) => (res.token ? onSignIn(res.token) : setError("The admin code or license manager password is not correct.")),
    onError: () => setError("Could not reach the server. Try again."),
  });
  return (
    <div className="mx-auto max-w-sm">
      <Card title="Admin authentication">
        <form
          className="space-y-4"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            setError("");
            if (code && password) m.mutate({ code, password });
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="admin-code">Admin access code</Label>
            <Input
              id="admin-code"
              type="password"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              autoComplete="off"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="license-manager-password">License manager password</Label>
            <Input
              id="license-manager-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="off"
            />
          </div>
          {error && (
            <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" className="w-full" disabled={m.isPending || !code || !password}>
            {m.isPending ? "Checking…" : "Open Admin Panel"}
          </Button>
        </form>
      </Card>
    </div>
  );
}

function Dashboard({ token, onSignOut }: { token: string; onSignOut: () => void }) {
  const qc = useQueryClient();
  const list = useServerFn(adminListLicensesFn);
  const logout = useServerFn(adminLogoutFn);
  const act = useServerFn(adminLicenseActionFn);

  const q = useQuery({ queryKey: ["admin-licenses", token], queryFn: () => list({ data: { token } }) });
  const authorized = q.data?.authorized;
  useEffect(() => {
    if (authorized === false) onSignOut();
  }, [authorized, onSignOut]);

  const refresh = () => qc.invalidateQueries({ queryKey: ["admin-licenses"] });
  const action = useMutation({
    mutationFn: (v: { id: string; action: "revoke" | "reset_devices" }) => act({ data: { token, ...v } }),
    onSuccess: refresh,
  });

  const now = new Date();
  const rows = q.data?.licenses ?? [];

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Admin Panel</h1>
        <Button
          variant="outline"
          onClick={() => {
            void logout({ data: { token } }).catch(() => undefined);
            onSignOut();
          }}
        >
          <LogOut /> Sign out
        </Button>
      </div>

      <GenerateLicense token={token} onCreated={refresh} />

      <AdminTemplates token={token} />

      <Card title={`Registered software users (${rows.length})`}>
        {q.isLoading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : q.isError ? (
          <p className="text-sm text-destructive">Could not load licenses.</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No licenses yet. Generate the first one above.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-muted-foreground">
                <tr className="border-b">
                  {["Customer", "Device ID", "License", "Created", "Validity", "Expires", "Status", ""].map((h) => (
                    <th key={h} className="px-2 py-2 font-semibold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.map((l) => {
                  const status = licenseStatus(
                    { revokedAt: l.revokedAt, expiresAt: l.expiresAt, deviceCount: l.devices.length },
                    now,
                  );
                  return (
                    <tr key={l.id} data-testid="license-row">
                      <td className="px-2 py-2.5 font-medium">{l.customerName}</td>
                      <td className="px-2 py-2.5 font-mono text-xs text-muted-foreground">
                        {l.devices.length
                          ? l.devices.map((d) => <div key={d.deviceId}>{d.deviceId}</div>)
                          : "No device yet"}
                        <div className="font-sans">
                          {l.devices.length}/{l.maxDevices} device(s)
                        </div>
                      </td>
                      <td className="px-2 py-2.5 font-mono text-xs">{maskKey(l.keyHint)}</td>
                      <td className="px-2 py-2.5">{fmt(l.createdAt)}</td>
                      <td className="px-2 py-2.5">{VALIDITY_LABELS[l.validity] ?? l.validity}</td>
                      <td className="px-2 py-2.5">{fmt(l.expiresAt)}</td>
                      <td className="px-2 py-2.5">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS[status].className}`}>
                          {STATUS[status].label}
                        </span>
                      </td>
                      <td className="px-2 py-2.5">
                        <div className="flex justify-end gap-1.5">
                          {l.devices.length > 0 && (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={action.isPending}
                              onClick={() => action.mutate({ id: l.id, action: "reset_devices" })}
                            >
                              Reset devices
                            </Button>
                          )}
                          {!l.revokedAt && (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={action.isPending}
                              onClick={() => {
                                if (window.confirm(`Revoke the license for ${l.customerName}? This cannot be undone.`))
                                  action.mutate({ id: l.id, action: "revoke" });
                              }}
                            >
                              Revoke
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <ChangeCode token={token} onChanged={onSignOut} />
    </>
  );
}

function GenerateLicense({ token, onCreated }: { token: string; onCreated: () => void }) {
  const create = useServerFn(adminCreateLicenseFn);
  const [name, setName] = useState("");
  const [validity, setValidity] = useState<Validity>("30_days");
  const [customMode, setCustomMode] = useState<"date" | "days">("date");
  const [customDate, setCustomDate] = useState("");
  const [customDays, setCustomDays] = useState("90");
  const [maxDevices, setMaxDevices] = useState("1");
  const [error, setError] = useState("");
  const [created, setCreated] = useState<{ key: string; expiresAt: string | null } | null>(null);
  const [copied, setCopied] = useState(false);

  const m = useMutation({
    mutationFn: () =>
      create({
        data: {
          token,
          customerName: name.trim(),
          validity,
          maxDevices: Number(maxDevices) || 1,
          ...(validity === "custom" && customMode === "date" ? { customDate } : {}),
          ...(validity === "custom" && customMode === "days" ? { customDays: Number(customDays) } : {}),
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) {
        setError(res.error === "unauthorized" ? "Your admin session ended. Sign in again." : res.error);
        return;
      }
      setCreated({ key: res.key, expiresAt: res.expiresAt });
      setCopied(false);
      setName("");
      onCreated();
    },
    onError: () => setError("Check the form and try again."),
  });

  async function copy() {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.key);
      setCopied(true);
    } catch {
      setError("Could not copy automatically. Select the key and copy it by hand.");
    }
  }

  return (
    <Card title="Generate a license">
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setError("");
          if (!name.trim()) {
            setError("Enter the customer's name.");
            return;
          }
          m.mutate();
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="customer-name">Customer name</Label>
          <Input id="customer-name" value={name} onChange={(e) => setName(e.target.value)} className="w-60" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="validity">License validity</Label>
          <select
            id="validity"
            value={validity}
            onChange={(e) => setValidity(e.target.value as Validity)}
            className={`${selectClass} block w-36`}
          >
            {Object.entries(VALIDITY_LABELS).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </div>
        {validity === "custom" && (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="custom-mode">Set by</Label>
              <select
                id="custom-mode"
                value={customMode}
                onChange={(e) => setCustomMode(e.target.value as "date" | "days")}
                className={`${selectClass} block w-36`}
              >
                <option value="date">Expiry date</option>
                <option value="days">Number of days</option>
              </select>
            </div>
            {customMode === "date" ? (
              <div className="space-y-1.5">
                <Label htmlFor="custom-date">Expiry date</Label>
                <Input id="custom-date" type="date" value={customDate} onChange={(e) => setCustomDate(e.target.value)} />
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="custom-days">Days</Label>
                <Input
                  id="custom-days"
                  type="number"
                  min="1"
                  value={customDays}
                  onChange={(e) => setCustomDays(e.target.value)}
                  className="w-28"
                />
              </div>
            )}
          </>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="max-devices">Devices allowed</Label>
          <Input
            id="max-devices"
            type="number"
            min="1"
            max="50"
            value={maxDevices}
            onChange={(e) => setMaxDevices(e.target.value)}
            className="w-28"
          />
        </div>
        <Button type="submit" disabled={m.isPending}>
          <KeyRound /> {m.isPending ? "Generating…" : "Generate License"}
        </Button>
      </form>
      {error && (
        <p role="alert" className="mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}
      {created && (
        <div className="mt-4 rounded-xl border border-primary/30 bg-primary/5 p-4">
          <p className="text-xs text-muted-foreground">
            New license key · expires {fmt(created.expiresAt)}. Copy it now: it is stored scrambled and cannot be shown
            again.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <code data-testid="new-key" className="select-all break-all font-mono text-base font-semibold">
              {created.key}
            </code>
            <Button variant="outline" size="sm" onClick={copy}>
              {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

function ChangeCode({ token, onChanged }: { token: string; onChanged: () => void }) {
  const change = useServerFn(adminChangeCodeFn);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const m = useMutation({
    mutationFn: () => change({ data: { token, current, next } }),
    onSuccess: (res) => {
      if (res.ok) {
        window.alert("Admin code changed. Sign in again with the new code.");
        onChanged();
      } else setError(res.error === "unauthorized" ? "Your admin session ended. Sign in again." : res.error);
    },
    onError: () => setError("Could not change the code. Try again."),
  });
  return (
    <Card title="Change admin code">
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setError("");
          if (next.length < 4) return setError("The new code needs at least 4 characters.");
          if (next !== confirm) return setError("The new code and its confirmation do not match.");
          m.mutate();
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="current-code">Current code</Label>
          <Input id="current-code" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="off" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="new-code">New code</Label>
          <Input id="new-code" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="off" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="confirm-code">Confirm new code</Label>
          <Input id="confirm-code" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
        </div>
        <Button type="submit" variant="outline" disabled={m.isPending}>
          {m.isPending ? "Saving…" : "Change code"}
        </Button>
      </form>
      <p className="mt-2 text-xs text-muted-foreground">Use a long code that is hard to guess before you publish.</p>
      {error && (
        <p role="alert" className="mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </Card>
  );
}
