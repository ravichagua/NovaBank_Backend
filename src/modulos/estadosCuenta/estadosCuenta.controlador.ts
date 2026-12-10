import { Response } from "express";
import type { SolicitudAutenticada } from "../../intermediarios/requerirAutenticacion";
import * as servicioEstadoCuenta from "./estadosCuenta.servicio";
import { esquemaEnviarEstadoCuenta } from "./estadosCuenta.validadores";
import { obtenerMetaSolicitud } from "../../libreria/metaSolicitud";

export async function manejadorEnviarEstadoCuenta(peticion: SolicitudAutenticada, respuesta: Response) {
  await servicioEstadoCuenta.enviarEstadoCuenta(peticion.user!.id, esquemaEnviarEstadoCuenta.parse(peticion.body), obtenerMetaSolicitud(peticion));
  respuesta.status(204).send();
}