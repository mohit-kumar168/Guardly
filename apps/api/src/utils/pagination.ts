import { z } from "zod";

export const cursorQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z
    .base64url()
    .max(64)
    .refine(
      (value) => z.uuid().safeParse(decodeCursor(value)).success,
      "Invalid cursor",
    )
    .optional(),
});

export type CursorQuery = z.infer<typeof cursorQuerySchema>;

export interface CursorPage<T> {
  data: T[];
  page: {
    nextCursor: string | null;
    hasMore: boolean;
  };
}

export function encodeCursor(value: string): string {
  return Buffer.from(value, "utf8").toString("base64url");
}

export function decodeCursor(cursor?: string): string | undefined {
  if (!cursor) return undefined;
  try {
    const decoded = Buffer.from(cursor, "base64url").toString("utf8");
    return decoded.length > 0 ? decoded : undefined;
  } catch {
    return undefined;
  }
}

export function buildCursorPage<T extends { id: string }>(
  rows: T[],
  limit: number,
  getCursor: (item: T) => string = (item) => item.id,
): CursorPage<T> {
  const hasMore = rows.length > limit;
  const data = hasMore ? rows.slice(0, limit) : rows;
  const last = data[data.length - 1];

  return {
    data,
    page: {
      nextCursor: hasMore && last ? encodeCursor(getCursor(last)) : null,
      hasMore,
    },
  };
}
