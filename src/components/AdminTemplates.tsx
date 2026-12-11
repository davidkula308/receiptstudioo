import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState, type ChangeEvent } from "react";
import { Pencil, Save, ScanText, Trash2, Upload, X } from "lucide-react";
import { ReceiptEditor } from "@/components/ReceiptEditor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { scanImage } from "@/lib/ocr";
import { loadImage, normalizeItems, type OcrItem } from "@/lib/receipt-engine";
import {
  adminDeleteTemplateFn,
  adminSaveTemplateFn,
  adminTemplateUploadFn,
  listStudioTemplatesFn,
} from "@/lib/templates.functions";

const TYPES: Record<string, "png" | "jpg" | "webp"> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
const SCANNING = "AI is scanning the image…";

interface Draft {
  id?: string;
  file?: File;
  image: HTMLImageElement;
  items: OcrItem[];
  name: string;
}

// Templates saved here appear under "Studio templates" for every licensed device.
export function AdminTemplates({ token }: { token: string }) {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const list = useServerFn(listStudioTemplatesFn);
  const upload = useServerFn(adminTemplateUploadFn);
  const saveFn = useServerFn(adminSaveTemplateFn);
  const deleteFn = useServerFn(adminDeleteTemplateFn);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [session, setSession] = useState(0);
  const [scanning, setScanning] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const q = useQuery({
    queryKey: ["admin-templates", token],
    queryFn: () => list({ data: { adminToken: token } }),
  });
  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ["admin-templates"] }),
      qc.invalidateQueries({ queryKey: ["studio-templates"] }),
    ]);

  async function scan(base: Draft) {
    setScanning(true);
    setError("");
    try {
      const items = await scanImage(base.image);
      setDraft((d) => (d && d.image === base.image ? { ...d, items } : d));
      setSession((s) => s + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The scan could not finish. Try again.");
    } finally {
      setScanning(false);
    }
  }

  function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setMessage("");
    if (!TYPES[file.type]) {
      setError("Use a PNG, JPG or WebP image.");
      return;
    }
    const r = new FileReader();
    r.onload = () => {
      loadImage(String(r.result))
        .then((image) => {
          const next: Draft = { file, image, items: [], name: file.name.replace(/\.[^.]+$/, "") };
          setDraft(next);
          setSession((s) => s + 1);
          return scan(next);
        })
        .catch(() => setError("Could not open that image."));
    };
    r.readAsDataURL(file);
  }

  const save = useMutation({
    mutationFn: async (d: Draft) => {
      let imagePath: string | undefined;
      if (!d.id) {
        const ext = d.file ? TYPES[d.file.type] : undefined;
        if (!d.file || !ext) throw new Error("Upload the template image again.");
        const up = await upload({ data: { token, ext } });
        if (!up.ok) throw new Error("Your admin session ended. Sign in again.");
        const { error: upErr } = await supabase.storage
          .from("studio-templates")
          .uploadToSignedUrl(up.path, up.uploadToken, d.file, { contentType: d.file.type });
        if (upErr) throw new Error("Could not upload the image. Try again.");
        imagePath = up.path;
      }
      const res = await saveFn({
        data: {
          token,
          name: d.name.trim(),
          items: d.items,
          ...(d.id ? { id: d.id } : {}),
          ...(imagePath ? { imagePath } : {}),
        },
      });
      if (!res.ok) {
        throw new Error(res.error === "unauthorized" ? "Your admin session ended. Sign in again." : res.error);
      }
      return d.name.trim();
    },
    onSuccess: async (savedName) => {
      setDraft(null);
      setMessage(`Saved "${savedName}". It is now in the studio templates.`);
      await refresh();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not save the template."),
  });

  const remove = useMutation({
    mutationFn: (id: string) => deleteFn({ data: { token, id } }),
    onSuccess: refresh,
  });

  const rows = q.data?.templates ?? [];

  return (
    <section className="rounded-2xl border bg-card p-5 shadow-panel sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold tracking-tight">Studio templates ({rows.length})</h2>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={onFile}
          className="hidden"
          aria-label="Template image file"
          data-testid="template-upload-input"
        />
        <Button onClick={() => fileRef.current?.click()} disabled={scanning || save.isPending}>
          <Upload /> Add template
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        Upload an image, check which text is a fixed label and which is an editable value, then save it. Saved
        templates appear in the studio for every licensed customer.
      </p>

      {message && (
        <p role="status" className="mt-3 rounded-lg bg-primary/10 px-3 py-2 text-sm text-primary">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}

      {q.isLoading ? (
        <p className="mt-4 text-sm text-muted-foreground">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">No templates yet.</p>
      ) : (
        <ul className="mt-4 divide-y rounded-xl border">
          {rows.map((t) => (
            <li
              key={t.id}
              data-testid="template-row"
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-2"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{t.name}</p>
                <p className="text-xs text-muted-foreground">
                  {normalizeItems(t.items).filter((i) => !i.locked).length} editable value(s) · updated{" "}
                  {new Date(t.updatedAt).toLocaleDateString()}
                </p>
              </div>
              <div className="flex shrink-0 gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`Edit ${t.name}`}
                  onClick={() => {
                    setError("");
                    setMessage("");
                    loadImage(t.imageUrl)
                      .then((image) => {
                        setDraft({ id: t.id, image, items: normalizeItems(t.items), name: t.name });
                        setSession((s) => s + 1);
                      })
                      .catch(() => setError("Could not open that template."));
                  }}
                >
                  <Pencil /> <span className="hidden sm:inline">Edit</span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`Delete ${t.name}`}
                  disabled={remove.isPending}
                  onClick={() => {
                    if (window.confirm(`Delete the template "${t.name}"? Customers will no longer see it.`))
                      remove.mutate(t.id);
                  }}
                >
                  <Trash2 /> <span className="hidden sm:inline">Delete</span>
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {draft && (
        <div className="mt-5 border-t pt-5">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="admin-template-name">Template name</Label>
              <Input
                id="admin-template-name"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                className="w-60"
              />
            </div>
            <Button
              onClick={() => {
                setError("");
                if (!draft.name.trim()) return setError("Give the template a name.");
                save.mutate(draft);
              }}
              disabled={scanning || save.isPending}
            >
              <Save /> {save.isPending ? "Saving…" : "Save to studio"}
            </Button>
            <Button variant="outline" onClick={() => void scan(draft)} disabled={scanning || save.isPending}>
              <ScanText /> Scan again
            </Button>
            <Button variant="ghost" onClick={() => setDraft(null)} disabled={save.isPending}>
              <X /> Close
            </Button>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            Dashed boxes are editable values; dotted boxes are fixed labels customers cannot change. Click a box to
            switch it, set what kind of value it is, or try an edit.
          </p>
          <div className="mt-3 flex justify-center rounded-xl border bg-muted/40 p-3 pb-16 sm:p-6 sm:pb-16">
            <ReceiptEditor
              key={session}
              image={draft.image}
              items={draft.items}
              onChange={(items) => setDraft({ ...draft, items })}
              manage
              busy={scanning ? SCANNING : null}
            />
          </div>
        </div>
      )}
    </section>
  );
}
