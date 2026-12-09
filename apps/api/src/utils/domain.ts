import { domainToASCII } from "node:url";
import { z } from "zod";

export const domainSchema = z
  .string()
  .trim()
  .min(1)
  .max(254)
  .transform((value, ctx) => {
    const domain = /^[^\s/:@?#%*\\]+$/u.test(value)
      ? domainToASCII(value).toLowerCase().replace(/\.$/, "")
      : "";
    const labels = domain.split(".");
    if (
      domain.length > 253 ||
      labels.length < 2 ||
      !/[a-z]/.test(labels.at(-1) ?? "") ||
      labels.some(
        (label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label),
      )
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Enter a DNS domain without a scheme, path or wildcard",
      });
      return z.NEVER;
    }
    return domain;
  });
