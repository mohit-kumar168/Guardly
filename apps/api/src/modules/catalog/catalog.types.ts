import { z } from "zod";

export const WebCategoryIdSchema = z.enum([
  "GAMBLING",
  "MALWARE",
  "SOCIAL",
  "GAMES",
  "STREAMING",
  "DRUGS",
  "VIOLENCE",
]);

export const AppCategoryIdSchema = z.enum([
  "SOCIAL",
  "GAMES",
  "VIDEO",
  "EDUCATION",
  "PRODUCTIVITY",
  "COMMUNICATION",
  "BROWSERS",
  "OTHER",
]);

export const domainListParamsSchema = z.object({
  categoryId: WebCategoryIdSchema,
});

export const listCatalogAppsQuerySchema = z.object({
  category: AppCategoryIdSchema.optional(),
});

export type WebCategoryId = z.infer<typeof WebCategoryIdSchema>;
export type AppCategoryId = z.infer<typeof AppCategoryIdSchema>;
export type DomainListParams = z.infer<typeof domainListParamsSchema>;
export type ListCatalogAppsQuery = z.infer<typeof listCatalogAppsQuerySchema>;

export interface CatalogAppEntry {
  appKey: string;
  label: string;
  category: AppCategoryId;
}

export interface DomainCategoryList {
  categoryId: WebCategoryId;
  version: number;
  sha256: string;
  domains: string[];
}
