import { z } from "zod";

const name = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9_-]*$/)
  .refine(
    (key) => !/^(?:signature|token|key|expires|authorization|constructor|prototype)$/i.test(key),
  );
const field = z.enum(["width", "height", "scale", "quality", "format", "fit", "gravity"]);
const map = z.partialRecord(field, name);
const value = z.string().trim().min(1);
const size = z.int().min(1).max(16384);
const scale = z.int().min(1).max(4);
const quality = z.int().min(1).max(100);
const allowed = z.array(value).refine((items) => new Set(items).size === items.length);
const config = z.strictObject({
  defaultWidth: size.optional(),
  defaultHeight: size.optional(),
  defaultScale: scale.optional(),
  defaultQuality: quality.optional(),
  defaultFormat: value.optional(),
  defaultFit: value.optional(),
  defaultGravity: value.optional(),
  minWidth: size.optional(),
  maxWidth: size.optional(),
  minHeight: size.optional(),
  maxHeight: size.optional(),
  minScale: scale.optional(),
  maxScale: scale.optional(),
  minQuality: quality.optional(),
  maxQuality: quality.optional(),
  allowedFormats: allowed.optional(),
  allowedGravities: allowed.optional(),
  allowedFits: allowed.optional(),
  parameterMap: map.optional(),
  valueMap: z.partialRecord(field, z.record(value, value)).optional(),
  compose: z
    .strictObject({
      placement: z.enum(["query", "path"]),
      queryParamName: name.optional(),
      keyMap: map,
      itemSeparator: z.string().regex(/^[,;]$/),
      pairSeparator: z.string().regex(/^[-_=]$/),
    })
    .refine((v) => v.placement === "path" || !!v.queryParamName)
    .optional(),
});
const overrides = z.strictObject({
  maxWidth: size.optional(),
  maxHeight: size.optional(),
  quality: quality.optional(),
  scale: scale.optional(),
  fit: z.enum(["COVER", "CONTAIN", "FILL", "INSIDE", "OUTSIDE"]).optional(),
  gravity: z
    .enum([
      ...(["CENTER", "TOP", "BOTTOM", "LEFT", "RIGHT"] as const),
      ...(["TOP_LEFT", "TOP_RIGHT", "BOTTOM_LEFT", "BOTTOM_RIGHT", "AUTO"] as const),
    ])
    .optional(),
  preferredContentType: z.enum(["JPG", "PNG", "WEBP", "AVIF"]).optional(),
});
export function validConfig(input: unknown) {
  const parsed = config.safeParse(input);
  if (!parsed.success) {
    return false;
  }
  return (["Width", "Height", "Scale", "Quality"] as const).every((k) => {
    const min = parsed.data[`min${k}`],
      max = parsed.data[`max${k}`];
    return min === undefined || max === undefined || min <= max;
  });
}
export function validOverrides(input: unknown) {
  return overrides.safeParse(input).success;
}
