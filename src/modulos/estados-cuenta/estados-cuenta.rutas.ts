import { Router } from "express";
import { z } from "zod";
import { statementLimiter } from "../../intermediarios/limiteTasa";
import { requerirAutenticacion, type SolicitudAutenticada } from "../../intermediarios/requerirAutenticacion";
import { asyncHandler } from "../../libreria/manejadorAsincrono";
import { enviarEstadoCuenta } from "./estados-cuenta.servicio";

const solicitud = z.object({
  month: z.number().int().min(1).max(12),
  year: z.number().int().min(2000).max(2099),
  password: z.string().min(12).max(64).regex(/^[!-~]+$/, "Usa entre 12 y 64 caracteres ASCII sin espacios"),
}).strict();

export const statementsRouter = Router();
statementsRouter.post("/send", requerirAutenticacion, statementLimiter, asyncHandler(async (req: SolicitudAutenticada, res) => {
  const { month, year, password } = solicitud.parse(req.body);
  await enviarEstadoCuenta(req.user!.id, year, month, password);
  res.status(204).end();
}));
