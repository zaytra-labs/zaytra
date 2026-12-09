import {
  FilterType,
  stringOperators,
  enumOperators,
  numberOperators,
  dateOperators,
  createStartsWithTransformer,
} from "@/layouts/filters";
import type { IFilterSchema } from "@/layouts/filters/core/types";

export const filterSchema: IFilterSchema[] = [
  {
    key: "width",
    description: "admin.media.page.filterSchema.explain.width",
    type: FilterType.Integer,
    operators: numberOperators,
    payloadKey: "width",
  },
  {
    key: "height",
    description: "admin.media.page.filterSchema.explain.height",
    type: FilterType.Integer,
    operators: numberOperators,
    payloadKey: "height",
  },
  {
    key: "usage",
    description: "admin.media.page.filterSchema.explain.usage",
    type: FilterType.Integer,
    operators: numberOperators,
    payloadKey: "usage.count",
  },
  {
    key: "media_type",
    description: "admin.media.page.filterSchema.explain.media_type",
    type: FilterType.String,
    operators: stringOperators,
    payloadKey: "mediaType",
  },
  {
    key: "processing_status",
    description: "admin.media.page.filterSchema.explain.processing_status",
    type: FilterType.String,
    operators: stringOperators,
    payloadKey: "processingStatus",
  },

  {
    key: "provider",
    description: "admin.media.page.filterSchema.filterByStorageProvider",
    type: FilterType.Enum,
    operators: enumOperators,
    payloadKey: "provider",
    options: [
      {
        label: "admin.media.page.filterSchema.s3",
        value: "S3",
      },
      {
        label: "admin.media.page.filterSchema.youtube",
        value: "YOUTUBE",
      },
      {
        label: "admin.media.page.filterSchema.vimeo",
        value: "VIMEO",
      },
      {
        label: "admin.media.page.filterSchema.url",
        value: "URL",
      },
      {
        label: "admin.media.page.filterSchema.local",
        value: "LOCAL",
      },
    ],
  },
  {
    key: "file_type",
    description: "admin.media.page.filterSchema.filterByFileType",
    type: FilterType.Enum,
    operators: enumOperators,
    payloadKey: "mimeType",
    options: [
      {
        label: "admin.media.page.filterSchema.png",
        value: "image/png",
      },
      {
        label: "admin.media.page.filterSchema.jpeg",
        value: "image/jpeg",
      },
      {
        label: "admin.media.page.filterSchema.gif",
        value: "image/gif",
      },
      {
        label: "admin.media.page.filterSchema.webp",
        value: "image/webp",
      },
      {
        label: "admin.media.page.filterSchema.svg",
        value: "image/svg+xml",
      },
      {
        label: "admin.media.page.filterSchema.mp4",
        value: "video/mp4",
      },
      {
        label: "admin.media.page.filterSchema.webm",
        value: "video/webm",
      },
      {
        label: "admin.media.page.filterSchema.pdf",
        value: "application/pdf",
      },
    ],
  },
  {
    key: "size",
    description: "admin.media.page.filterSchema.filterByFileSizeInBytes",
    type: FilterType.Number,
    operators: numberOperators,
    payloadKey: "sizeBytes",
  },
  {
    key: "date_created",
    description: "admin.media.page.filterSchema.filterByCreationDate",
    type: FilterType.Date,
    operators: dateOperators,
    payloadKey: "createdAt",
  },
];

export const mediaFilterTransformers = {
  mimeType: createStartsWithTransformer(),
};
