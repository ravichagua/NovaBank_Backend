import { Router } from "express";
import { z } from "zod";
import { requerirAutenticacion, type SolicitudAutenticada } from "../../intermediarios/requerirAutenticacion";
import { asyncHandler } from "../../libreria/manejadorAsincrono";
import { obtenerMetaSolicitud } from "../../libreria/metaSolicitud";
import * as servicio from "./retiros.servicio";

export const withdrawalsRouter = Router();
withdrawalsRouter.use(requerirAutenticacion);

withdrawalsRouter.post("/", asyncHandler(async (req: SolicitudAutenticada, res) => {
  const { amount } = z.object({ amount: z.number().positive().max(10000).multipleOf(0.01) }).strict().parse(req.body);
  res.status(201).json(await servicio.crearRetiro(req.user!.id, amount, obtenerMetaSolicitud(req)));
}));

withdrawalsRouter.post("/:id/cancel", asyncHandler(async (req: SolicitudAutenticada, res) => {
  await servicio.cancelarRetiro(req.user!.id, req.params.id);
  res.status(204).end();
}));

withdrawalsRouter.post("/:id/renew", asyncHandler(async (req: SolicitudAutenticada, res) => {
  res.json(await servicio.renovarRetiro(req.user!.id, req.params.id));
}));
