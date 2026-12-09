import { EmptySectionPage } from "@/shared/components/empty-section-page";
import { useIntl } from "react-intl";

export default function WebsitePagesPage() {
  const adminIntl = useIntl();
  return (
    <EmptySectionPage
      name="website-pages"
      title={adminIntl.formatMessage({
        id: "admin.media.websitePages.page.pages",
      })}
    />
  );
}
