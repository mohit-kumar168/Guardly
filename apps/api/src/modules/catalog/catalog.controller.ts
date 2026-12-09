import { requestContext } from "../../utils/requestContext";
import type { Request, Response } from "express";
import { ApiResponse } from "../../utils";
import { catalogService } from "./catalog.service";
import type { DomainListParams, ListCatalogAppsQuery } from "./catalog.types";

function matchesIfNoneMatch(
  headerValue: string | string[] | undefined,
  etag: string,
): boolean {
  if (!headerValue) return false;
  const raw = Array.isArray(headerValue) ? headerValue.join(",") : headerValue;
  const unquotedEtag = etag.slice(1, -1);

  return raw
    .split(",")
    .map((candidate) => candidate.trim().replace(/^W\//, ""))
    .some(
      (candidate) =>
        candidate === "*" || candidate === etag || candidate === unquotedEtag,
    );
}

export const catalogController = {
  async getDomainList(req: Request, res: Response) {
    const { categoryId } = requestContext(
      req.validated?.params,
    ) as DomainListParams;
    const list = catalogService.getDomainList(categoryId);
    const etag = `"v${list.version}-${list.sha256.slice(0, 12)}"`;

    if (matchesIfNoneMatch(req.headers["if-none-match"], etag)) {
      return res.status(304).end();
    }

    res.setHeader("ETag", etag);
    res.setHeader("Cache-Control", "public, max-age=3600");
    return ApiResponse.success(list, "Domain list fetched").send(res);
  },

  async listApps(req: Request, res: Response) {
    const { category } = (req.validated?.query ?? {}) as ListCatalogAppsQuery;
    const apps = catalogService.listApps(category);
    return ApiResponse.success(apps, "App catalog fetched").send(res);
  },
};
