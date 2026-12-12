<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules

- Receipt fields have one current value: `OcrItem.value` in `src/lib/receipt-engine.ts`. Edits, Randomize, saving, loading and both canvases read and write only that; `text` is the untouched OCR reading. Why: a second "replacement" copy let the preview drift from the editor.
- All canvas drawing and template storage live in `src/lib/receipt-engine.ts`; `drawGenerated` always ends with `drawWatermark`. Why: preview and export must be the same watermarked image.
- What a customer keeps on their device stays in the browser IndexedDB database `ReceiptStudioDemoDB`: store `templates` holds their clean named templates ("Originals", saved with values reset), store `drafts` holds automatically saved edits (newest few kept). New stores are added by raising the version, never by renaming. Why: keeps templates saved by earlier versions loading, and images are too large for localStorage.
- Lettering is matched per image in `styleItems`: each candidate typeface is drawn over the original pixels and the closest one is stored in `style.fontFamily`; candidates must be web fonts loaded in `__root.tsx` and by `ensureFonts`. Why: an edit must look the same on every device, not depend on installed fonts.
- Templates the admin prepares live in the `studio_templates` table and the private `studio-templates` bucket, reached only through `src/lib/templates.server.ts`; reads need a valid device registration or admin session. Why: customers get ready-made templates without any browser access to the table.
- Text detection runs in `src/lib/ocr.ts`; `buildItems` in the engine splits rows into locked labels and editable values. Locked items are never edited, randomized or redrawn. Why: headings must stay exactly as the image shows them.
- `src/components/ReceiptEditor.tsx` is the only editing surface (studio and admin): overlays on one canvas drawn by `drawGenerated`. Why: the preview is the edit, so the two cannot differ.
- Licensing is decided on the server: pure rules in `src/lib/license-rules.ts`, database work in `src/lib/licensing.server.ts`, server functions in `src/lib/licensing.functions.ts`. Licensing tables have RLS with no policies and are reached only through the service-role client. Why: the browser must never read keys, codes or sessions.
- License keys, device tokens and admin sessions are stored as SHA-256 hashes; the admin code as salted PBKDF2. Why: a database leak must not reveal usable secrets.
- `/admin` is not behind the license gate; every admin server function checks the admin session token itself. Why: the seller's own device has no license.
- Theme and editor height come from `src/lib/app-settings.tsx` (localStorage). Why: one place for device preferences.
