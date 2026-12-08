import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Logo } from "@/components/AppHeader";
import { activateLicenseFn, validateDeviceFn } from "@/lib/licensing.functions";
import type { RejectReason } from "@/lib/license-rules";

const DEVICE_KEY = "rs-device-id";
const TOKEN_KEY = "rs-device-token";

const MESSAGES: Record<RejectReason, string> = {
  invalid: "That license key is not valid. Check it and try again.",
  expired: "This license has expired. Contact your seller to renew it.",
  revoked: "This license has been revoked. Contact your seller.",
  device_limit: "This license is already in use on its maximum number of devices.",
};

function getDeviceId(): string {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

type State = "checking" | "locked" | "unlocked";

// The licensing server decides access on every launch; the browser only keeps the
// device's registration token, which is useless once the license is expired or revoked.
export function LicenseGate({ children }: { children: ReactNode }) {
  const activate = useServerFn(activateLicenseFn);
  const validate = useServerFn(validateDeviceFn);
  const [state, setState] = useState<State>("checking");
  const [message, setMessage] = useState("");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);

  const check = useCallback(async () => {
    setState("checking");
    try {
      const token = localStorage.getItem(TOKEN_KEY);
      if (!token) {
        setState("locked");
        return;
      }
      const res = await validate({ data: { deviceId: getDeviceId(), token } });
      if (res.ok) {
        setState("unlocked");
        return;
      }
      localStorage.removeItem(TOKEN_KEY);
      setMessage(
        res.reason === "invalid"
          ? "This device is no longer registered. Enter your license key again."
          : MESSAGES[res.reason],
      );
      setState("locked");
    } catch {
      setMessage("Could not reach the licensing service. Check your connection and try again.");
      setState("locked");
    }
  }, [validate]);

  useEffect(() => {
    void check();
  }, [check]);

  async function unlock(e: FormEvent) {
    e.preventDefault();
    if (!key.trim()) {
      setMessage("Enter your license key.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const res = await activate({ data: { key: key.trim(), deviceId: getDeviceId() } });
      if (res.ok) {
        localStorage.setItem(TOKEN_KEY, res.token);
        setState("unlocked");
      } else {
        setMessage(MESSAGES[res.reason]);
      }
    } catch {
      setMessage("Could not reach the licensing service. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (state === "unlocked") return <>{children}</>;

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border bg-card p-8 shadow-panel">
        <div className="flex items-center gap-3">
          <Logo className="size-11" />
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Receipt Studio</h1>
            <p className="text-sm text-muted-foreground">Enter your license key to continue</p>
          </div>
        </div>
        {state === "checking" ? (
          <p className="mt-8 text-sm text-muted-foreground" role="status">
            Checking this device's license…
          </p>
        ) : (
          <form onSubmit={unlock} className="mt-8 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="license-key">License key</Label>
              <Input
                id="license-key"
                value={key}
                onChange={(e) => setKey(e.target.value)}
                placeholder="RS-XXXXX-XXXXX-XXXXX-XXXXX"
                autoComplete="off"
                spellCheck={false}
                className="h-11 font-mono uppercase"
              />
            </div>
            {message && (
              <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {message}
              </p>
            )}
            <Button type="submit" className="h-11 w-full" disabled={busy}>
              {busy ? "Checking…" : "Unlock"}
            </Button>
          </form>
        )}
        <p className="mt-6 text-center text-xs text-muted-foreground">
          Selling this software?{" "}
          <Link to="/admin" className="font-medium text-primary hover:underline">
            Admin Panel
          </Link>
        </p>
      </div>
    </main>
  );
}
