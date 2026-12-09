import { ApiError } from "../../utils";
import { catalogRepository } from "./catalog.repository";
import type {
  AppCategoryId,
  CatalogAppEntry,
  DomainCategoryList,
  WebCategoryId,
} from "./catalog.types";

export const catalogService = {
  getDomainList: (categoryId: WebCategoryId): DomainCategoryList => {
    const list = catalogRepository.findDomainListByCategory(categoryId);
    if (!list) {
      throw ApiError.notFound(
        `Domain list not found for category: ${categoryId}`,
        [],
        "NOT_FOUND",
      );
    }
    return list;
  },

  lookupAppCategory: (appKey: string): AppCategoryId => {
    const entry = catalogRepository.findAppByKey(appKey);
    return entry?.category ?? "OTHER";
  },

  getPackagesForCategory: (category: AppCategoryId): string[] => {
    return catalogRepository
      .findAppsByCategory(category)
      .map((entry) => entry.appKey);
  },

  listApps: (category?: AppCategoryId): CatalogAppEntry[] => {
    return catalogRepository.findAppsByCategory(category);
  },
};
