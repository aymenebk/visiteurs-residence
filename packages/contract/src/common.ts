import { z } from "zod";

export const Uuid = z.uuid();

/** RFC 3339 date-time with an offset (the backend sends UTC: `…Z`). */
export const DateTime = z.iso.datetime({ offset: true });

/**
 * A response enum that also accepts values added by later contract versions (research 002 D-8):
 * clients MUST treat unknown values as a generic case instead of failing to parse.
 */
export function openEnum<const T extends readonly [string, ...string[]]>(
  values: T,
  description: string,
): z.ZodType<T[number] | (string & {})> {
  return z.string().describe(`${description} Known values: ${values.join(", ")}.`);
}
