// Feature 002 — record a call to a Bloc representative (reason is CDC-OPT).
import { z } from "zod";

import { BlocNumber } from "./blocs";
import { Uuid } from "./common";
import { ItemTiming } from "./visits";

/** Calls carry the timing fields too, so a call made offline keeps its real time (005). */
export const CallRequest = ItemTiming.extend({
  bloc: BlocNumber,
  vehicleId: Uuid.nullable().optional(),
  reason: z.string().max(200).nullable().optional(),
});
export type CallRequest = z.infer<typeof CallRequest>;
