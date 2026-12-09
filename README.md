# Receiptstudioo

# Receipt Studio – Incremental Upgrade Instructions

I want you to upgrade the existing Receipt Studio application. This is an enhancement to an already working application, NOT a request to create a completely new application.

## 1. MOST IMPORTANT: PRESERVE THE EXISTING APPLICATION

Before making any changes:

- Inspect the entire existing project and understand how it works.
- Preserve the current workflow, functionality, components, OCR integration, template storage, image upload, original preview and generated preview.
- Preserve the existing layout and overall visual identity. Improve the appearance carefully without unnecessarily redesigning everything.
- Do not remove existing features simply because you are adding new ones.
- Do not replace working functionality with mock functionality.
- Do not introduce unnecessary dependencies.
- Do not overwrite existing data or saved templates.
- Keep existing integrations working.

Make changes incrementally and test each feature.

## 2. DEMO TEMPLATE AND PREVIEW

The application uses an uploaded image as a template for creating clearly identified demonstration previews.

Keep the existing small red DEMO indicator on the generated preview.

Important:
- The DEMO indicator must remain visible on every generated preview and exported image.
- It should be small, professional and positioned neatly in a corner.
- Do not add repeated DEMO or SAMPLE labels throughout the interface.
- Do not remove the original template or its original preview.
- Preserve the existing template dimensions, layout and visual comparison workflow.

The purpose is to allow users to edit and test demonstration template content while ensuring generated outputs remain clearly identified as demonstrations.

## 3. IMPROVE THE OCR FIELD EDITOR

The current OCR editor displays too many individual cards, making the interface unnecessarily long.

Change this into a compact, professional list.

Each detected field should have:

- Field name or detected text.
- Current value.
- Edit button.
- Randomize button where applicable.

When the user clicks Edit:
- Expand a small inline editing area beneath that field.
- Display an input containing the current value.
- Show Save and Cancel buttons.
- Save should update the actual field value used by the application.

When Randomize is clicked:
- Generate a new demonstration value appropriate to the field type.
- Immediately update the field's current value.
- Mark the field as modified.
- Ensure the new value remains after saving and refreshing the preview.

CRITICAL BUG FIX:
Currently, randomized values can be displayed in the editor but the generated preview may continue using the original OCR value.

Fix the underlying state-management logic.

There must be one authoritative current value for every field. Both manually edited values and randomized values must update that value. Saving, generating, switching previews and loading saved templates must consistently use the latest saved values.

Do not silently restore original OCR values.

Add a Randomize All option that updates all supported demonstration fields.

## 4. ADJUSTABLE EDITOR HEIGHT

Add a setting that allows users to adjust the height of the OCR editing controls.

The purpose is to make the editing controls easier to compare visually with the original template.

Allow the user to increase or decrease the editing row/input height.

The setting should:
- Have a sensible default.
- Apply consistently to the editing controls.
- Update the interface immediately.
- Persist the selected height in local settings.

Do not distort the original image or generated preview dimensions.

## 5. PROFESSIONAL INTERFACE IMPROVEMENTS

Keep the existing overall structure and workflow, but polish the visual presentation.

Improve:
- Typography.
- Spacing.
- Button consistency.
- Border radius.
- Shadows.
- Input styling.
- Section organization.
- Responsive behavior.

Use professional cards where they improve organization, but keep OCR results in the compact list described above.

Add:
- Light theme.
- Dark theme.
- Theme toggle.
- Settings button.

Remember the user's selected theme between sessions.

Do not make the interface unnecessarily complicated.

## 6. SETTINGS PAGE

Add a Settings section accessible through a clearly visible Settings button.

Include:
- Appearance settings.
- Light/dark theme selection.
- Editor height adjustment.
- Admin Panel access.

Preserve existing application functionality while adding these settings.

## 7. ADMIN PANEL AND LICENSE MANAGEMENT

I want to sell this software to individual customers.

Create an Admin Panel accessible through:

Settings → Admin Panel → Admin authentication.

For initial development, use 4300 as the default admin access code. Allow the administrator to change it.

For production, implement secure administrator authentication. Do not expose administrator secrets in frontend JavaScript or public database records.

The Admin Panel should contain a dashboard showing registered software users.

Display:
- Customer name.
- Device ID.
- License key or masked license identifier.
- Date created.
- License validity.
- Expiry date.
- License status.

Add a license-generation section.

The administrator should be able to:
1. Enter the customer's name.
2. Select license validity.
3. Choose one of the following:
   - 30 days.
   - 1 year.
   - Lifetime.
   - Custom.
4. If Custom is selected, display controls to specify the expiry date or duration.
5. Click Generate License.
6. Generate a unique license key.
7. Display the generated key.
8. Provide a Copy button.

Generated keys must be unique and stored securely.

## 8. CUSTOMER LICENSE UNLOCK PAGE

When the application is opened on a device that has not yet been licensed, show a license-unlock page before allowing access to the main application.

The page should contain:
- Receipt Studio branding.
- License key input.
- Unlock button.
- Clear validation messages.

When the customer enters a valid license:
- Validate it against the licensing backend.
- Register the device.
- Associate the device with that license.
- Unlock the application.

When the key is invalid, expired, revoked or already at its permitted device limit, show an appropriate error.

On subsequent launches, validate the existing device registration and allow access if the license remains valid.

Do not rely exclusively on localStorage or browser variables for license security.

## 9. BACKEND AND DATABASE

Inspect the existing backend and database before making changes.

Reuse existing infrastructure where appropriate.

Implement proper database structures for:
- Licenses.
- Customers.
- Device registrations.
- License activation history.
- Administrator authentication.

Enforce license validation server-side.

Use secure key generation, server-side expiry checks and appropriate access controls.

Never expose secret API keys or administrator credentials in client-side code.

Do not create fake users or pretend that frontend-only license checks provide commercial security.

## 10. TESTING AND ACCEPTANCE REQUIREMENTS

Before considering the work complete, test the following:

1. Existing templates still load.
2. New templates can still be uploaded and saved.
3. OCR still detects text.
4. OCR results appear in a compact list.
5. Editing a field updates its current value.
6. Randomizing a field updates its current value.
7. Saving does not restore the original value.
8. Refreshing the generated preview displays the latest saved demonstration values.
9. Randomize All works.
10. Editor height adjustment works.
11. Light and dark themes work.
12. Theme preference persists.
13. Admin authentication works.
14. Administrator can change the admin code.
15. Administrator can generate and copy license keys.
16. Valid licenses unlock the application.
17. Invalid and expired licenses are rejected.
18. Device registration is persisted securely.
19. Existing saved templates and functionality remain intact.
20. The small red DEMO indicator remains visible in generated and exported previews.

## FINAL INSTRUCTION

Do not start over. Do not replace the existing application.

Work directly on the current Receipt Studio project, preserve everything that already works, and implement these additions as a compatible upgrade.

First inspect the existing code, identify the components and files that need modification, then implement the upgrade in manageable stages.

Do not claim that a feature is complete until it has actually been implemented and tested. Report any backend configuration or deployment steps that still require attention.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://receiptstudioo.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/6e977654-8f4f-44e2-8222-1e6f32c765c9).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
