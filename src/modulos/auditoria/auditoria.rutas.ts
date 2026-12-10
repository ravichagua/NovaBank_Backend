import { Router } from "express";
import { z } from "zod";
import { auditLimiter } from "../../intermediarios/limiteTasa";
import { requerirAutenticacion, type SolicitudAutenticada } from "../../intermediarios/requerirAutenticacion";
import { asyncHandler } from "../../libreria/manejadorAsincrono";
import { obtenerMetaSolicitud } from "../../libreria/metaSolicitud";
import { prisma } from "../../libreria/prisma";

const evento = z.strictObject({
  action: z.literal("screen_view"),
  screen: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,79}$/),
});
const lote = z.strictObject({ events: z.array(evento).min(1).max(50) });

export const auditRouter = Router();

auditRouter.post("/events", requerirAutenticacion, auditLimiter, asyncHandler(async (req: SolicitudAutenticada, res) => {
  const { events } = lote.parse(req.body);
  const { ip, country, city, device, platform, appVersion } = obtenerMetaSolicitud(req);
  await prisma.auditLog.createMany({
    data: events.map(({ action, screen }) => ({
      userId: req.user!.id,
      category: "NAVEGACION",
      action,
      screen,
      ip,
      country,
      city,
      device: device?.slice(0, 60),
      platform: platform?.slice(0, 15),
      appVersion: appVersion?.slice(0, 20),
    })),
  });
  res.status(204).end();
}));
