import { z } from "zod";
import { Response } from "express";
import type { SolicitudAutenticada } from "../../intermediarios/requerirAutenticacion";
import * as servicioTransacciones from "./transacciones.servicio";

const periodo = z.enum(["7d", "30d", "90d", "all"]);
const consultaPaginada = z.object({
  period: periodo.default("all"),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.string().uuid().optional(),
});

export async function manejadorListarTransacciones(peticion: SolicitudAutenticada, respuesta: Response) {
  if (peticion.query.period !== undefined || peticion.query.cursor !== undefined) {
    const { period, limit, cursor } = consultaPaginada.parse(peticion.query);
    respuesta.json(await servicioTransacciones.paginaTransacciones(peticion.user!.id, period, limit, cursor));
    return;
  }
  const solicitado = Number(peticion.query.limit);
  const limite = Number.isInteger(solicitado) && solicitado > 0 ? Math.min(solicitado, 200) : 50;
  const items = await servicioTransacciones.listarTransacciones(peticion.user!.id, limite);
  respuesta.json({ items });
}

export async function manejadorResumenGastos(peticion: SolicitudAutenticada, respuesta: Response) {
  const seleccionado = periodo.default("30d").parse(peticion.query.period);
  respuesta.json(await servicioTransacciones.resumenGastos(peticion.user!.id, seleccionado));
}
