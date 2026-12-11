import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";

// Templates the administrator prepares for every licensed device. The table and the
// image bucket are reachable only from here, through the service-role client.
const BUCKET = "studio-templates";
export const IMAGE_PATH = /^[0-9a-f-]{36}\.(png|jpg|webp)$/;

export interface SharedTemplate {
  id: string;
  name: string;
  imageUrl: string;
  items: Json;
  updatedAt: string;
}

export async function listTemplates(): Promise<SharedTemplate[]> {
  const { data, error } = await supabaseAdmin
    .from("studio_templates")
    .select("id, name, image_path, items, updated_at")
    .order("name")
    .limit(200);
  if (error) throw new Error("Could not load templates");
  if (!data.length) return [];
  const { data: signed, error: sErr } = await supabaseAdmin.storage
    .from(BUCKET)
    .createSignedUrls(
      data.map((t) => t.image_path),
      3600,
    );
  if (sErr) throw new Error("Could not load template images");
  const urls = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
  return data.flatMap((t) => {
    const imageUrl = urls.get(t.image_path);
    return imageUrl ? [{ id: t.id, name: t.name, imageUrl, items: t.items, updatedAt: t.updated_at }] : [];
  });
}

export async function createUpload(ext: "png" | "jpg" | "webp"): Promise<{ path: string; uploadToken: string }> {
  const path = `${crypto.randomUUID()}.${ext}`;
  const { data, error } = await supabaseAdmin.storage.from(BUCKET).createSignedUploadUrl(path);
  if (error || !data) throw new Error("Could not prepare the upload");
  return { path, uploadToken: data.token };
}

export async function saveTemplate(input: {
  id?: string;
  name: string;
  imagePath?: string;
  items: Json[];
}): Promise<string> {
  const now = new Date().toISOString();
  if (input.id) {
    const { data, error } = await supabaseAdmin
      .from("studio_templates")
      .update({ name: input.name, items: input.items, updated_at: now })
      .eq("id", input.id)
      .select("id")
      .maybeSingle();
    if (error || !data) throw new Error("Could not save the template");
    return data.id;
  }
  if (!input.imagePath) throw new Error("A new template needs its image");
  const { data, error } = await supabaseAdmin
    .from("studio_templates")
    .insert({ name: input.name, image_path: input.imagePath, items: input.items })
    .select("id")
    .single();
  if (error || !data) throw new Error("Could not save the template");
  return data.id;
}

export async function deleteTemplate(id: string): Promise<void> {
  const { data, error } = await supabaseAdmin
    .from("studio_templates")
    .delete()
    .eq("id", id)
    .select("image_path")
    .maybeSingle();
  if (error) throw new Error("Could not delete the template");
  if (data) await supabaseAdmin.storage.from(BUCKET).remove([data.image_path]);
}
