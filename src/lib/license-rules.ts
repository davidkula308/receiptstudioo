// Pure licensing rules shared by the server and the tests. No I/O here.

export type Validity = "30_days" | "1_year" | "lifetime" | "custom";
export type LicenseStatus = "active" | "not_activated" | "expired" | "revoked";
export type RejectReason = "invalid" | "expired" | "revoked" | "device_limit";

// 32 unambiguous characters, so one random byte masked to 5 bits maps without bias.
export const KEY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const KEY_BODY_LENGTH = 20;

export function formatKey(body: string): string {
  return `RS-${(body.match(/.{1,5}/g) ?? []).join("-")}`;
}

export function keyFromBytes(bytes: Uint8Array): string {
  let body = "";
  for (let i = 0; i < KEY_BODY_LENGTH; i++) body += KEY_ALPHABET[(bytes[i] ?? 0) & 31];
  return formatKey(body);
}

/** Canonical form used for hashing: uppercase letters and digits only. */
export function normalizeKey(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function isWellFormedKey(normalized: string): boolean {
  if (!normalized.startsWith("RS") || normalized.length !== KEY_BODY_LENGTH + 2) return false;
  return [...normalized.slice(2)].every((c) => KEY_ALPHABET.includes(c));
}

export function maskKey(hint: string): string {
  return `RS-•••••-•••••-•••••-${hint}`;
}

export interface CustomValidity {
  date?: string; // YYYY-MM-DD
  days?: number;
}

const DAY = 86_400_000;

/** Expiry for a new license; null means it never expires. Throws on an unusable custom value. */
export function computeExpiry(validity: Validity, now: Date, custom?: CustomValidity): Date | null {
  if (validity === "lifetime") return null;
  if (validity === "30_days") return new Date(now.getTime() + 30 * DAY);
  if (validity === "1_year") {
    const d = new Date(now);
    d.setUTCFullYear(d.getUTCFullYear() + 1);
    return d;
  }
  if (custom?.days !== undefined) {
    if (!Number.isInteger(custom.days) || custom.days < 1) throw new Error("Enter a whole number of days.");
    return new Date(now.getTime() + custom.days * DAY);
  }
  if (custom?.date && /^\d{4}-\d{2}-\d{2}$/.test(custom.date)) {
    const d = new Date(`${custom.date}T23:59:59.999Z`);
    if (Number.isNaN(d.getTime())) throw new Error("Enter a valid expiry date.");
    if (d.getTime() <= now.getTime()) throw new Error("The expiry date must be in the future.");
    return d;
  }
  throw new Error("Choose an expiry date or a number of days.");
}

export function isExpired(expiresAt: string | null, now: Date): boolean {
  return expiresAt !== null && new Date(expiresAt).getTime() <= now.getTime();
}

export function licenseStatus(
  l: { revokedAt: string | null; expiresAt: string | null; deviceCount: number },
  now: Date,
): LicenseStatus {
  if (l.revokedAt) return "revoked";
  if (isExpired(l.expiresAt, now)) return "expired";
  return l.deviceCount > 0 ? "active" : "not_activated";
}

/** Why a device may not use this license, or null when it may. */
export function checkActivation(
  l: {
    revokedAt: string | null;
    expiresAt: string | null;
    maxDevices: number;
    deviceCount: number;
    alreadyRegistered: boolean;
  },
  now: Date,
): RejectReason | null {
  if (l.revokedAt) return "revoked";
  if (isExpired(l.expiresAt, now)) return "expired";
  if (!l.alreadyRegistered && l.deviceCount >= l.maxDevices) return "device_limit";
  return null;
}
