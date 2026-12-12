import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  checkActivation,
  computeExpiry,
  isExpired,
  isWellFormedKey,
  keyFromBytes,
  normalizeKey,
  type CustomValidity,
  type RejectReason,
  type Validity,
} from "./license-rules";

// Used only until the administrator sets their own code; after that the stored hash wins.
const DEFAULT_ADMIN_CODE = "4300";
const DEFAULT_LICENSE_MANAGER_PASSWORD_HASH = "8a288c6433c42b1253d39c09aebc208b61802cf618be088029cd6e4a44b21dde";
const SESSION_MS = 8 * 60 * 60 * 1000;

const enc = new TextEncoder();
const toHex = (buf: ArrayBuffer | Uint8Array) =>
  [...(buf instanceof Uint8Array ? buf : new Uint8Array(buf))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

async function sha256Hex(value: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", enc.encode(value)));
}

function randomHex(bytes: number): string {
  return toHex(crypto.getRandomValues(new Uint8Array(bytes)));
}

async function hashCode(code: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(code), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt), iterations: 100_000 },
    key,
    256,
  );
  return toHex(bits);
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function verifyAdminCode(code: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from("admin_settings")
    .select("code_hash, code_salt")
    .maybeSingle();
  if (error) throw new Error("Could not read admin settings");
  if (!data) return safeEqual(await sha256Hex(code), await sha256Hex(DEFAULT_ADMIN_CODE));
  return safeEqual(await hashCode(code, data.code_salt), data.code_hash);
}

async function verifyLicenseManagerPassword(password: string): Promise<boolean> {
  const configuredHash = process.env["LICENSE_MANAGER_PASSWORD_SHA256"]?.trim().toLowerCase();
  const expectedHash = configuredHash && /^[a-f0-9]{64}$/.test(configuredHash)
    ? configuredHash
    : DEFAULT_LICENSE_MANAGER_PASSWORD_HASH;
  return safeEqual(await sha256Hex(password), expectedHash);
}

export async function adminLogin(code: string, licenseManagerPassword: string): Promise<string | null> {
  if (!(await verifyAdminCode(code))) return null;
  if (!(await verifyLicenseManagerPassword(licenseManagerPassword))) return null;
  const token = randomHex(32);
  await supabaseAdmin.from("admin_sessions").delete().lt("expires_at", new Date().toISOString());
  const { error } = await supabaseAdmin.from("admin_sessions").insert({
    token_hash: await sha256Hex(token),
    expires_at: new Date(Date.now() + SESSION_MS).toISOString(),
  });
  if (error) throw new Error("Could not start admin session");
  return token;
}

export async function isAdmin(token: string): Promise<boolean> {
  if (!token) return false;
  const { data } = await supabaseAdmin
    .from("admin_sessions")
    .select("expires_at")
    .eq("token_hash", await sha256Hex(token))
    .maybeSingle();
  return !!data && new Date(data.expires_at).getTime() > Date.now();
}

export async function adminLogout(token: string): Promise<void> {
  await supabaseAdmin.from("admin_sessions").delete().eq("token_hash", await sha256Hex(token));
}

export async function changeAdminCode(current: string, next: string): Promise<boolean> {
  if (!(await verifyAdminCode(current))) return false;
  const salt = randomHex(16);
  const { error } = await supabaseAdmin.from("admin_settings").upsert({
    id: true,
    code_hash: await hashCode(next, salt),
    code_salt: salt,
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error("Could not save the new code");
  // Every other admin session ends when the code changes.
  await supabaseAdmin.from("admin_sessions").delete().gt("expires_at", "1970-01-01");
  return true;
}

export async function createLicense(input: {
  customerName: string;
  validity: Validity;
  custom?: CustomValidity;
  maxDevices: number;
}): Promise<{ key: string; expiresAt: string | null }> {
  const expires = computeExpiry(input.validity, new Date(), input.custom);
  const { data: customer, error: cErr } = await supabaseAdmin
    .from("customers")
    .insert({ name: input.customerName })
    .select("id")
    .single();
  if (cErr || !customer) throw new Error("Could not save the customer");

  for (let attempt = 0; attempt < 5; attempt++) {
    const key = keyFromBytes(crypto.getRandomValues(new Uint8Array(20)));
    const { error } = await supabaseAdmin.from("licenses").insert({
      customer_id: customer.id,
      key_hash: await sha256Hex(normalizeKey(key)),
      key_hint: key.slice(-5),
      validity: input.validity,
      expires_at: expires ? expires.toISOString() : null,
      max_devices: input.maxDevices,
    });
    if (!error) return { key, expiresAt: expires ? expires.toISOString() : null };
    if (error.code !== "23505") break; // only a duplicate key is worth retrying
  }
  await supabaseAdmin.from("customers").delete().eq("id", customer.id);
  throw new Error("Could not save the license");
}

export interface LicenseRow {
  id: string;
  customerName: string;
  keyHint: string;
  validity: string;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  maxDevices: number;
  devices: { deviceId: string; registeredAt: string }[];
}

export async function listLicenses(): Promise<LicenseRow[]> {
  const { data, error } = await supabaseAdmin
    .from("licenses")
    .select(
      "id, key_hint, validity, expires_at, max_devices, revoked_at, created_at, customers(name), device_registrations(device_id, registered_at)",
    )
    .order("created_at", { ascending: false })
    .limit(1000);
  if (error) throw new Error("Could not load licenses");
  return (data ?? []).map((l) => ({
    id: l.id,
    customerName: l.customers?.name ?? "",
    keyHint: l.key_hint,
    validity: l.validity,
    createdAt: l.created_at,
    expiresAt: l.expires_at,
    revokedAt: l.revoked_at,
    maxDevices: l.max_devices,
    devices: (l.device_registrations ?? []).map((d) => ({
      deviceId: d.device_id,
      registeredAt: d.registered_at,
    })),
  }));
}

export async function revokeLicense(id: string): Promise<void> {
  const { error } = await supabaseAdmin
    .from("licenses")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw new Error("Could not revoke the license");
}

export async function resetDevices(id: string): Promise<void> {
  const { error } = await supabaseAdmin.from("device_registrations").delete().eq("license_id", id);
  if (error) throw new Error("Could not reset devices");
}

async function logEvent(licenseId: string | null, deviceId: string, event: string, reason?: string) {
  await supabaseAdmin
    .from("license_activations")
    .insert({ license_id: licenseId, device_id: deviceId, event, reason: reason ?? null });
}

export type LicenseResult =
  | { ok: true; token: string; expiresAt: string | null }
  | { ok: false; reason: RejectReason };

export async function activateLicense(rawKey: string, deviceId: string): Promise<LicenseResult> {
  const key = normalizeKey(rawKey);
  const reject = async (licenseId: string | null, reason: RejectReason): Promise<LicenseResult> => {
    await logEvent(licenseId, deviceId, "rejected", reason);
    return { ok: false, reason };
  };
  if (!isWellFormedKey(key)) return reject(null, "invalid");

  const { data: lic, error } = await supabaseAdmin
    .from("licenses")
    .select("id, expires_at, revoked_at, max_devices")
    .eq("key_hash", await sha256Hex(key))
    .maybeSingle();
  if (error) throw new Error("Could not check the license");
  if (!lic) return reject(null, "invalid");

  const { data: devices, error: dErr } = await supabaseAdmin
    .from("device_registrations")
    .select("device_id")
    .eq("license_id", lic.id);
  if (dErr) throw new Error("Could not check devices");
  const alreadyRegistered = (devices ?? []).some((d) => d.device_id === deviceId);
  const reason = checkActivation(
    {
      revokedAt: lic.revoked_at,
      expiresAt: lic.expires_at,
      maxDevices: lic.max_devices,
      deviceCount: devices?.length ?? 0,
      alreadyRegistered,
    },
    new Date(),
  );
  if (reason) return reject(lic.id, reason);

  const token = randomHex(32);
  const { error: uErr } = await supabaseAdmin.from("device_registrations").upsert(
    {
      license_id: lic.id,
      device_id: deviceId,
      token_hash: await sha256Hex(token),
      last_validated_at: new Date().toISOString(),
    },
    { onConflict: "license_id,device_id" },
  );
  if (uErr) throw new Error("Could not register the device");

  // Two devices activating at the same moment could both pass the check above.
  const { count } = await supabaseAdmin
    .from("device_registrations")
    .select("id", { count: "exact", head: true })
    .eq("license_id", lic.id);
  if (!alreadyRegistered && (count ?? 0) > lic.max_devices) {
    await supabaseAdmin
      .from("device_registrations")
      .delete()
      .eq("license_id", lic.id)
      .eq("device_id", deviceId);
    return reject(lic.id, "device_limit");
  }

  await logEvent(lic.id, deviceId, "activated");
  return { ok: true, token, expiresAt: lic.expires_at };
}

export async function validateDevice(deviceId: string, token: string): Promise<LicenseResult> {
  const { data: reg, error } = await supabaseAdmin
    .from("device_registrations")
    .select("id, license_id, licenses(expires_at, revoked_at)")
    .eq("device_id", deviceId)
    .eq("token_hash", await sha256Hex(token))
    .maybeSingle();
  if (error) throw new Error("Could not check the device");
  if (!reg || !reg.licenses) return { ok: false, reason: "invalid" };
  const reason: RejectReason | null = reg.licenses.revoked_at
    ? "revoked"
    : isExpired(reg.licenses.expires_at, new Date())
      ? "expired"
      : null;
  if (reason) {
    await logEvent(reg.license_id, deviceId, "validation_failed", reason);
    return { ok: false, reason };
  }
  await supabaseAdmin
    .from("device_registrations")
    .update({ last_validated_at: new Date().toISOString() })
    .eq("id", reg.id);
  return { ok: true, token, expiresAt: reg.licenses.expires_at };
}
