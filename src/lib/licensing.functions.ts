import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import * as lic from "./licensing.server";

const token = z.string().min(1).max(200);
const deviceId = z.string().min(8).max(100);

export const activateLicenseFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ key: z.string().min(1).max(100), deviceId }).parse(d))
  .handler(async ({ data }) => lic.activateLicense(data.key, data.deviceId));

export const validateDeviceFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ deviceId, token }).parse(d))
  .handler(async ({ data }) => lic.validateDevice(data.deviceId, data.token));

export const adminLoginFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ code: z.string().min(1).max(64), password: z.string().min(1).max(64) }).parse(d))
  .handler(async ({ data }) => ({ token: await lic.adminLogin(data.code, data.password) }));

export const adminLogoutFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ token }).parse(d))
  .handler(async ({ data }) => {
    await lic.adminLogout(data.token);
    return { ok: true };
  });

export const adminListLicensesFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ token }).parse(d))
  .handler(async ({ data }) => {
    if (!(await lic.isAdmin(data.token))) return { authorized: false as const, licenses: [] };
    return { authorized: true as const, licenses: await lic.listLicenses() };
  });

export const adminCreateLicenseFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        token,
        customerName: z.string().trim().min(1).max(120),
        validity: z.enum(["30_days", "1_year", "lifetime", "custom"]),
        customDate: z.string().max(10).optional(),
        customDays: z.number().int().min(1).max(36500).optional(),
        maxDevices: z.number().int().min(1).max(50),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    if (!(await lic.isAdmin(data.token))) return { ok: false as const, error: "unauthorized" };
    try {
      const created = await lic.createLicense({
        customerName: data.customerName,
        validity: data.validity,
        maxDevices: data.maxDevices,
        custom: {
          ...(data.customDate ? { date: data.customDate } : {}),
          ...(data.customDays !== undefined ? { days: data.customDays } : {}),
        },
      });
      return { ok: true as const, ...created };
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : "Could not create the license" };
    }
  });

export const adminLicenseActionFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ token, id: z.string().uuid(), action: z.enum(["revoke", "reset_devices"]) }).parse(d),
  )
  .handler(async ({ data }) => {
    if (!(await lic.isAdmin(data.token))) return { ok: false };
    if (data.action === "revoke") await lic.revokeLicense(data.id);
    else await lic.resetDevices(data.id);
    return { ok: true };
  });

export const adminChangeCodeFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({ token, current: z.string().min(1).max(64), next: z.string().min(4).max(64) })
      .parse(d),
  )
  .handler(async ({ data }) => {
    if (!(await lic.isAdmin(data.token))) return { ok: false as const, error: "unauthorized" };
    const changed = await lic.changeAdminCode(data.current, data.next);
    return changed
      ? { ok: true as const }
      : { ok: false as const, error: "The current code is not correct." };
  });
