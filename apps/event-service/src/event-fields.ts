import { z } from "zod";
export const text = z
  .string()
  .trim()
  .min(1)
  .refine((value) => !value.includes("\0"));

export const timezone = text.refine((value) => {
  if (!/^(UTC|[A-Za-z_]+\/[A-Za-z0-9_+/-]+)$/.test(value)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
});
