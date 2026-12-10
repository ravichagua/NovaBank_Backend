import { Router } from "express";
import { z } from "zod";
import { requerirAutenticacion, type SolicitudAutenticada } from "../../intermediarios/requerirAutenticacion";
import { asyncHandler } from "../../libreria/manejadorAsincrono";
import { obtenerMetaSolicitud } from "../../libreria/metaSolicitud";
import * as servicios from "./servicios.servicio";

const afiliacion = z.object({
  billerKey: z.string().trim().min(1).max(60),
  supplyNumber: z.string().trim().regex(/^[0-9A-Za-z-]{4,30}$/),
}).strict();
const filtro = z.object({ q: z.string().trim().max(80).optional() });

export const billsRouter = Router();
billsRouter.use(requerirAutenticacion);

billsRouter.get("/catalog", asyncHandler(async (req, res) => {
  const { q } = filtro.parse(req.query);
  res.json({ items: await servicios.listarProveedores(q) });
}));

billsRouter.get("/", asyncHandler(async (req: SolicitudAutenticada, res) => {
  res.json({ items: await servicios.listarRecibos(req.user!.id) });
}));

billsRouter.post("/affiliate", asyncHandler(async (req: SolicitudAutenticada, res) => {
  const { billerKey, supplyNumber } = afiliacion.parse(req.body);
  res.json(await servicios.afiliar(req.user!.id, billerKey, supplyNumber));
}));

billsRouter.post("/:id/pay", asyncHandler(async (req: SolicitudAutenticada, res) => {
  res.json(await servicios.pagarRecibo(req.user!.id, req.params.id, obtenerMetaSolicitud(req)));
}));

billsRouter.post("/:id/suspend", asyncHandler(async (req: SolicitudAutenticada, res) => {
  res.json(await servicios.establecerSuspension(req.user!.id, req.params.id, true));
}));

billsRouter.post("/:id/resume", asyncHandler(async (req: SolicitudAutenticada, res) => {
  res.json(await servicios.establecerSuspension(req.user!.id, req.params.id, false));
}));
