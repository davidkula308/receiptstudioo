import { describe, expect, it } from "vitest";
import {
  checkActivation,
  computeExpiry,
  isWellFormedKey,
  keyFromBytes,
  licenseStatus,
  normalizeKey,
} from "@/lib/license-rules";

const now = new Date("2026-12-08T12:00:00.000Z");
const past = "2026-12-01T00:00:00.000Z";
const future = "2027-01-01T00:00:00.000Z";
const base = { revokedAt: null, expiresAt: future, maxDevices: 1, deviceCount: 0, alreadyRegistered: false };

describe("license validity", () => {
  it("30 days expires 30 days after creation", () => {
    expect(computeExpiry("30_days", now)?.toISOString()).toBe("2027-01-07T12:00:00.000Z");
  });
  it("1 year expires one year after creation", () => {
    expect(computeExpiry("1_year", now)?.toISOString()).toBe("2027-12-08T12:00:00.000Z");
  });
  it("lifetime never expires", () => {
    expect(computeExpiry("lifetime", now)).toBeNull();
  });
  it("custom takes a number of days or an expiry date", () => {
    expect(computeExpiry("custom", now, { days: 10 })?.toISOString()).toBe("2026-12-18T12:00:00.000Z");
    expect(computeExpiry("custom", now, { date: "2027-03-01" })?.toISOString()).toBe("2027-03-01T23:59:59.999Z");
  });
  it("custom rejects a past date or no value", () => {
    expect(() => computeExpiry("custom", now, { date: "2026-01-01" })).toThrow();
    expect(() => computeExpiry("custom", now, {})).toThrow();
  });
});

describe("license activation", () => {
  it("a valid license with a free device slot unlocks", () => {
    expect(checkActivation(base, now)).toBeNull();
  });
  it("an expired license is rejected", () => {
    expect(checkActivation({ ...base, expiresAt: past }, now)).toBe("expired");
  });
  it("a revoked license is rejected", () => {
    expect(checkActivation({ ...base, revokedAt: past }, now)).toBe("revoked");
  });
  it("a license at its device limit rejects a new device but not a registered one", () => {
    expect(checkActivation({ ...base, deviceCount: 1 }, now)).toBe("device_limit");
    expect(checkActivation({ ...base, deviceCount: 1, alreadyRegistered: true }, now)).toBeNull();
  });
  it("reports status for the dashboard", () => {
    expect(licenseStatus({ revokedAt: null, expiresAt: future, deviceCount: 1 }, now)).toBe("active");
    expect(licenseStatus({ revokedAt: null, expiresAt: null, deviceCount: 0 }, now)).toBe("not_activated");
    expect(licenseStatus({ revokedAt: null, expiresAt: past, deviceCount: 1 }, now)).toBe("expired");
    expect(licenseStatus({ revokedAt: past, expiresAt: future, deviceCount: 1 }, now)).toBe("revoked");
  });
});

describe("license keys", () => {
  it("are formatted RS-XXXXX-XXXXX-XXXXX-XXXXX and accepted however they are typed", () => {
    const key = keyFromBytes(Uint8Array.from({ length: 20 }, (_, i) => i * 7));
    expect(key).toMatch(/^RS(-[A-HJ-NP-Z2-9]{5}){4}$/);
    expect(isWellFormedKey(normalizeKey(` ${key.toLowerCase().replace(/-/g, " ")} `))).toBe(true);
  });
  it("reject malformed keys", () => {
    expect(isWellFormedKey(normalizeKey("hello"))).toBe(false);
    expect(isWellFormedKey(normalizeKey("RS-00000-00000-00000-00000"))).toBe(false);
  });
});
