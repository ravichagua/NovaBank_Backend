import { Request, Response } from "express";
import { z } from "zod";
import type { SolicitudAutenticada } from "../../intermediarios/requerirAutenticacion";
import * as servicioRecibos from "./recibos.servicio";
import { esquemaAfiliacion } from "./recibos.validadores";
import { obtenerMetaSolicitud } from "../../libreria/metaSolicitud";

export async function manejadorObtenerCatalogo(_peticion: Request, respuesta: Response) {
  respuesta.json({ items: await servicioRecibos.obtenerCatalogo() });
}

export async function manejadorListarRecibos(peticion: SolicitudAutenticada, respuesta: Response) {
  respuesta.json({ items: await servicioRecibos.listarRecibos(peticion.user!.id) });
}

export async function manejadorAfiliar(peticion: SolicitudAutenticada, respuesta: Response) {
  const entrada = esquemaAfiliacion.parse(peticion.body);
  const recibo = await servicioRecibos.afiliarServicio(peticion.user!.id, entrada.billerKey, entrada.supplyNumber, obtenerMetaSolicitud(peticion));
  respuesta.status(201).json(recibo);
}

const esquemaParametros = z.object({ id: z.string().uuid() });

export async function manejadorPagarRecibo(peticion: SolicitudAutenticada, respuesta: Response) {
  await servicioRecibos.pagarRecibo(peticion.user!.id, esquemaParametros.parse(peticion.params).id, obtenerMetaSolicitud(peticion));
  respuesta.status(204).send();
}

export async function manejadorSuspenderServicio(peticion: SolicitudAutenticada, respuesta: Response) {
  respuesta.json(await servicioRecibos.suspenderServicio(peticion.user!.id, esquemaParametros.parse(peticion.params).id, obtenerMetaSolicitud(peticion)));
}

export async function manejadorReanudarServicio(peticion: SolicitudAutenticada, respuesta: Response) {
  respuesta.json(await servicioRecibos.reanudarServicio(peticion.user!.id, esquemaParametros.parse(peticion.params).id, obtenerMetaSolicitud(peticion)));
}