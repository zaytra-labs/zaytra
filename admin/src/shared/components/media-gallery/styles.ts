export const mediaGalleryStyles = {
  mediaGrid:
    "grid grid-cols-8 [grid-gap:8px] relative [&_>_*:nth-child(1)]:[grid-column-start:span_2] [&_>_*:nth-child(1)]:[grid-row-start:span_2]",
  mediaGridOverlay:
    "absolute top-0 left-0 right-0 bottom-0 grid grid-cols-8 [grid-gap:8px] pointer-events-none [&_>_*:nth-child(1)]:[grid-column-start:span_2] [&_>_*:nth-child(1)]:[grid-row-start:span_2]",
  placeholderCell:
    "aspect-[1/1] w-full rounded-md border border-dashed border-input bg-muted box-border",
  spacerCell: "aspect-[1/1]",
  uploadCell: "aspect-[1/1] w-full",
  mediaItem:
    "relative rounded-md overflow-hidden bg-card aspect-[1/1] cursor-grab [&:hover_.media-actions]:opacity-100",
  mediaItemDragging: "opacity-50",
  mediaItemSelected: "shadow-[inset_0_0_0_1px_var(--primary)]",
  mediaImage: "w-full h-full object-cover",
  mediaActions: "absolute top-1 right-1 z-[2] opacity-0 transition-opacity duration-200",
  itemBadge: "absolute top-1 left-1 z-[2] pointer-events-none",
  uploadArea:
    "w-full h-full flex flex-col items-center justify-center bg-muted border border-dashed border-input rounded-lg cursor-pointer transition-all duration-200 box-border hover:border-primary hover:bg-[color-mix(in_srgb,_color-mix(in_oklab,_var(--primary)_5%,_transparent)_50%,_var(--card))]",
  uploadIcon: "text-xl text-muted-foreground mb-1",
  draggerIcon: "text-2xl text-muted-foreground mb-2",
  draggerTitle: "text-base",
  uploadText: "text-xs text-muted-foreground",
  fileInfo:
    "absolute bottom-0 left-0 right-0 py-1 px-2 bg-[linear-gradient(transparent,_rgb(0_0_0_/_0.5))] text-primary-foreground text-[10px] overflow-hidden text-ellipsis whitespace-nowrap",
  footer: "flex justify-between items-center mt-3 text-xs text-muted-foreground",
  emptyContainer: "col-span-full py-10 px-5",
  emptyUploadArea:
    "py-10 px-5 border border-dashed border-input rounded-lg bg-muted cursor-pointer transition-all duration-200 hover:border-primary hover:bg-[color-mix(in_srgb,_color-mix(in_oklab,_var(--primary)_5%,_transparent)_50%,_var(--card))]",
  listContainer: "flex flex-col gap-4",
  listSection: "flex flex-col gap-2",
  listSectionTitle: "text-xs font-medium uppercase tracking-[0]",
  listItem:
    "flex items-center gap-3 p-2 rounded-lg border border-input bg-card cursor-grab hover:bg-muted",
  listItemDragging: "opacity-50",
  listItemSelected: "border-primary",
  listItemSelectionMode: "cursor-pointer",
  listItemStatic: "cursor-pointer",
  listItemMedia: "flex items-center gap-2 shrink-0",
  listItemImage: "w-10 h-10 rounded-md object-cover shrink-0",
  listItemInfo: "flex-1 min-w-0 flex flex-col",
  listItemName: "text-[13px] font-medium overflow-hidden text-ellipsis whitespace-nowrap",
  listItemMeta: "text-xs text-muted-foreground flex items-center gap-2",
  listItemActions: "flex items-center gap-1 shrink-0",
  dragHandle: "cursor-grab text-muted-foreground hover:text-foreground",
  emptySelectionState: "py-3 px-2 border border-dashed border-input rounded-lg bg-muted",
};
