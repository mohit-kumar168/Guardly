import { z } from "zod";

export const timezoneSchema = z
  .string()
  .trim()
  .max(64)
  .refine((timezone) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: timezone });
      return !/^[+-]/.test(timezone);
    } catch {
      return false;
    }
  }, "Use an IANA time zone");
