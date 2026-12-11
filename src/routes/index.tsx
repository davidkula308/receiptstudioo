import { createFileRoute } from "@tanstack/react-router";
import { AppHeader } from "@/components/AppHeader";
import { LicenseGate } from "@/components/LicenseGate";
import { Studio } from "@/components/Studio";

const title = "Receipt Studio – demonstration template workspace";
const description = "Upload a receipt layout, edit its text directly on the image and build clearly marked demonstration previews.";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

function Index() {
  return (
    <LicenseGate>
      <div className="min-h-screen bg-background">
        <AppHeader subtitle="Template workspace · edit on the image" />
        <Studio />
      </div>
    </LicenseGate>
  );
}
