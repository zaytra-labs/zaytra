export type LinkRequest = () => Promise<string | null | undefined>;

/**
 * Open a provider page in a new tab. Its link expires, so it is requested on each click. When the
 * browser blocks the tab, the link replaces the page only while its owner is still there.
 */
export async function openProviderLink(request: LinkRequest, present: () => boolean) {
  // Open synchronously so popup blockers do not swallow the tab after the request.
  const tab = window.open("about:blank", "_blank");
  if (tab) {
    tab.opener = null;
  }
  try {
    const url = await request();
    if (!url) {
      throw Error("Provider link unavailable");
    }
    if (tab) {
      tab.location.replace(url);
    } else if (present()) {
      window.location.assign(url);
    }
  } catch (error) {
    tab?.close();
    throw error;
  }
}
