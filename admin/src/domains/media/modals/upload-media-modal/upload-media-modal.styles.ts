import { createStyles } from "antd-style";

export const useStyles = createStyles(({ token }) => ({
  // Tabs section
  tabsContainer: {
    marginBottom: 0,
    paddingTop: token.paddingSM,
    "& .ant-tabs-nav": {
      marginBottom: 0,
      paddingInline: 16,
    },
    // react-icons icons are inline svg on the baseline: center them with the label
    "& .ant-tabs-tab-btn": {
      display: "inline-flex",
      alignItems: "center",
    },
    "& .ant-tabs-tab-icon": {
      display: "inline-flex",
    },
  },

  // Tab content area
  tabContent: {
    padding: 16,
  },

  // On the media library tab the section and the table stretch to the full modal height
  fillSection: {
    flex: 1,
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
  },
  fillSectionBody: {
    flex: 1,
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
  },
  tabContentFill: {
    flex: 1,
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
  },

  // Library tab
  library: {
    display: "flex",
    flexDirection: "column",
    gap: token.marginSM,
    flex: 1,
    minHeight: 0,
  },
  libraryToolbar: {
    flexShrink: 0,
  },
  libraryGrid: {
    flex: 1,
    minHeight: 400,
    width: "100%",
  },

  // Upload dragger area
  draggerWrapper: {
    display: "flex",
    flexDirection: "column",
  },
  // URL input section
  urlSection: {
    display: "flex",
    flexDirection: "column",
    gap: 16,
  },
  urlInputWrapper: {
    display: "flex",
    gap: 12,
  },
  urlInput: {
    flex: 1,
  },
  urlButton: {
    minWidth: 100,
  },
  urlHint: {
    fontSize: token.fontSizeSM,
    color: token.colorTextTertiary,
    margin: 0,
  },
  previewSectionBody: {
    display: "flex",
    flexDirection: "column",
    gap: token.marginSM,
  },
  previewGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))",
    gap: 12,
  },
  urlResult: { display: "flex", flexDirection: "column", gap: 8, minWidth: 0 },
  previewItem: {
    position: "relative" as const,
    aspectRatio: "1",
    borderRadius: 8,
    overflow: "hidden",
    border: `1px solid ${token.colorBorder}`,
    background: token.colorBgContainer,
  },
  previewImage: {
    width: "100%",
    height: "100%",
    objectFit: "cover" as const,
  },
  previewVideo: {
    width: "100%",
    height: "100%",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "#000",
    color: "#fff",
    fontSize: token.fontSizeSM,
    textAlign: "center" as const,
  },
  previewRemove: {
    position: "absolute" as const,
    top: 4,
    right: 4,
    background: "rgba(0, 0, 0, 0.6)",
    color: "#fff",
    border: "none",
    borderRadius: "50%",
    width: 24,
    height: 24,
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    transition: "all 0.2s ease",
    "&:hover": {
      background: "rgba(0, 0, 0, 0.8)",
    },
  },
}));
