// Feature 002 — Blocs and their representative (read). Editing is feature 004.
import { z } from "zod";

/** Blocs 01–11 (CDC §10). */
export const BlocNumber = z.int().min(1).max(11);

/** Apartments 01–42 (CDC §10). */
export const ApartmentNumber = z.int().min(1).max(42);

export const Bloc = z.object({
  number: BlocNumber,
  representativeName: z.string().nullable(),
  representativePhone: z.string().nullable(),
});
export type Bloc = z.infer<typeof Bloc>;

export const BlocList = z.array(Bloc);
