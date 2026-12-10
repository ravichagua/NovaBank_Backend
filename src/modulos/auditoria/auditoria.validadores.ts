import { z } from "zod";

const esquemaEvento = z.object({
  action: z.string().trim().min(1).max(120),
  screen: z.string().trim().max(120).optional(),
  success: z.boolean().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export const esquemaRegistrarEventos = z.object({ events: z.array(esquemaEvento).min(1).max(50) });