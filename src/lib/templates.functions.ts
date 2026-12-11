import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { Json } from "@/integrations/supabase/types";
import * as lic from "./licensing.server";
import * as tpl from "./templates.server";

const token = z.string().min(1).max(200);
const box = z.object({ x0: z.number(), y0: z.number(), x1: z.number(), y1: z.number() });
const item = z.object({
  text: z.string().min(1).max(500),
  value: z.string().min(1).max(500),
  box: box.nullable(),
  type: z.enum(["amount", "balance", "address", "txid", "date", "network", "other"]),
  locked: z.boolean(),
  style: z.object({
    fontSize: z.number().positive().max(2000),
    fontWeight: z.number().min(100).max(900),
    color: z.string().max(40),
    align: z.enum(["left", "center", "right"]),
    fontFamily: z.string().max(120).optional(),
    scaleX: z.number().min(0.5).max(2).optional(),
    bg: z.string().max(40).optional(),
  }),
});

// A licensed device or a signed-in administrator may read the shared templates.
export const listStudioTemplatesFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        deviceId: z.string().min(8).max(100).optional(),
        token: token.optional(),
        adminToken: token.optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const allowed =
      (data.adminToken ? await lic.isAdmin(data.adminToken) : false) ||
      (data.deviceId && data.token ? (await lic.validateDevice(data.deviceId, data.token)).ok : false);
    if (!allowed) return { authorized: false as const, templates: [] };
    return { authorized: true as const, templates: await tpl.listTemplates() };
  });

export const adminTemplateUploadFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ token, ext: z.enum(["png", "jpg", "webp"]) }).parse(d))
  .handler(async ({ data }) => {
    if (!(await lic.isAdmin(data.token))) return { ok: false as const };
    return { ok: true as const, ...(await tpl.createUpload(data.ext)) };
  });

export const adminSaveTemplateFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        token,
        id: z.string().uuid().optional(),
        name: z.string().trim().min(1).max(80),
        imagePath: z.string().regex(tpl.IMAGE_PATH).optional(),
        items: z.array(item).max(600),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    if (!(await lic.isAdmin(data.token))) return { ok: false as const, error: "unauthorized" };
    try {
      const id = await tpl.saveTemplate({
        name: data.name,
        items: data.items as unknown as Json[],
        ...(data.id ? { id: data.id } : {}),
        ...(data.imagePath ? { imagePath: data.imagePath } : {}),
      });
      return { ok: true as const, id };
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : "Could not save the template" };
    }
  });

export const adminDeleteTemplateFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ token, id: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    if (!(await lic.isAdmin(data.token))) return { ok: false };
    await tpl.deleteTemplate(data.id);
    return { ok: true };
  });
