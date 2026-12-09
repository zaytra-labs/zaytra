import { createStyles } from "antd-style";

export const useStyles = createStyles(({ token }) => ({
  content: {
    display: "flex",
    flexDirection: "column",
    gap: token.marginSM,
    height: "100%",
    minHeight: 0,
    overflowY: "auto",
    paddingBottom: token.padding,
  },
  tabGroup: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
    flex: 1,
    minHeight: 0,
  },
  tabs: {
    "& > .ant-tabs-nav": { marginBottom: 0 },
  },
  list: { display: "flex", flexDirection: "column", gap: token.marginSM, flex: 1, minHeight: 350 },
  grid: { flex: 1, minHeight: 280, width: "100%" },
  stats: {
    display: "grid",
    gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
    gap: token.marginSM,
    "@media (max-width: 640px)": { gridTemplateColumns: "1fr" },
  },
  json: {
    margin: 0,
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
    fontFamily: token.fontFamilyCode,
  },
  sourceSelect: { minWidth: 220, maxWidth: "100%" },
  modalBody: {
    paddingInline: token.padding,
    display: "flex",
    flexDirection: "column",
    gap: token.margin,
  },
  table: { height: 300, minHeight: 200 },
}));
