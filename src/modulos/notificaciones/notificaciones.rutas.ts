import { Router } from "express";
import { z } from "zod";
import { ErrorHttp } from "../../intermediarios/manejadorErrores";
import { requerirAutenticacion, type SolicitudAutenticada } from "../../intermediarios/requerirAutenticacion";
import { asyncHandler } from "../../libreria/manejadorAsincrono";
import { prisma } from "../../libreria/prisma";

export const notificationsRouter = Router();
notificationsRouter.use(requerirAutenticacion);

notificationsRouter.get("/", asyncHandler(async (req: SolicitudAutenticada, res) => {
  const limite = z.coerce.number().int().min(1).max(200).catch(50).parse(req.query.limit);
  const items = await prisma.notification.findMany({
    where: { userId: req.user!.id },
    orderBy: { createdAt: "desc" },
    take: limite,
    omit: { userId: true },
  });
  res.json({ items });
}));

notificationsRouter.post("/read-all", asyncHandler(async (req: SolicitudAutenticada, res) => {
  await prisma.notification.updateMany({ where: { userId: req.user!.id, unread: true }, data: { unread: false } });
  res.status(204).end();
}));

notificationsRouter.post("/:id/read", asyncHandler(async (req: SolicitudAutenticada, res) => {
  const cambio = await prisma.notification.updateMany({ where: { id: req.params.id, userId: req.user!.id }, data: { unread: false } });
  if (!cambio.count) throw new ErrorHttp(404, "Notificación no encontrada");
  res.status(204).end();
}));

notificationsRouter.delete("/", asyncHandler(async (req: SolicitudAutenticada, res) => {
  await prisma.notification.deleteMany({ where: { userId: req.user!.id } });
  res.status(204).end();
}));
