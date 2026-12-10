import { Request, Response } from "express";
import { z } from "zod";
import * as servicioAdmin from "./administracion.servicio";
import type { SolicitudAutenticada } from "../../intermediarios/requerirAutenticacion";
import { obtenerMetaSolicitud } from "../../libreria/metaSolicitud";

const esquemaPaginacion = z.object({ pagina: z.coerce.number().int().min(1).default(1), limite: z.coerce.number().int().min(1).max(100).default(20) });
function strParam(query: Request["query"], clave: string): string | undefined {
  const valor = query[clave];
  return typeof valor === "string" && valor.length ? valor : undefined;
}
function numParam(query: Request["query"], clave: string): number | undefined {
  const valor = strParam(query, clave);
  if (valor === undefined) return undefined;
  const numero = Number(valor);
  return Number.isFinite(numero) ? numero : undefined;
}

export async function manejadorEstadisticas(_peticion: Request, respuesta: Response) { respuesta.json(await servicioAdmin.obtenerEstadisticas()); }

export async function manejadorListarUsuarios(peticion: Request, respuesta: Response) {
  const { pagina, limite } = esquemaPaginacion.parse(peticion.query);
  respuesta.json(await servicioAdmin.listarUsuarios({ busqueda: strParam(peticion.query, "busqueda"), estado: strParam(peticion.query, "estado"), desde: strParam(peticion.query, "desde"), hasta: strParam(peticion.query, "hasta"), saldoMin: numParam(peticion.query, "saldoMin"), saldoMax: numParam(peticion.query, "saldoMax"), pagina, limite }));
}

export async function manejadorDetalleUsuario(peticion: Request, respuesta: Response) { respuesta.json(await servicioAdmin.obtenerUsuarioDetalle(peticion.params.id)); }

const esquemaActualizarUsuario = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  email: z.string().trim().toLowerCase().email().optional(),
  phone: z.string().trim().max(20).optional().nullable(),
  dni: z.string().trim().max(15).optional().nullable(),
});

export async function manejadorActualizarUsuario(peticion: SolicitudAutenticada, respuesta: Response) {
  respuesta.json(await servicioAdmin.actualizarUsuario(peticion.params.id, esquemaActualizarUsuario.parse(peticion.body), peticion.user!.id, obtenerMetaSolicitud(peticion)));
}
export async function manejadorSuspenderUsuario(peticion: SolicitudAutenticada, respuesta: Response) { respuesta.json(await servicioAdmin.suspenderUsuario(peticion.params.id, peticion.user!.id, obtenerMetaSolicitud(peticion))); }
export async function manejadorActivarUsuario(peticion: SolicitudAutenticada, respuesta: Response) { respuesta.json(await servicioAdmin.activarUsuario(peticion.params.id, peticion.user!.id, obtenerMetaSolicitud(peticion))); }
export async function manejadorDesbloquearUsuario(peticion: SolicitudAutenticada, respuesta: Response) { respuesta.json(await servicioAdmin.desbloquearUsuario(peticion.params.id, peticion.user!.id, obtenerMetaSolicitud(peticion))); }
export async function manejadorEliminarUsuario(peticion: SolicitudAutenticada, respuesta: Response) { respuesta.json(await servicioAdmin.eliminarUsuario(peticion.params.id, peticion.user!.id, obtenerMetaSolicitud(peticion))); }
export async function manejadorRestaurarUsuario(peticion: SolicitudAutenticada, respuesta: Response) { respuesta.json(await servicioAdmin.restaurarUsuario(peticion.params.id, peticion.user!.id, obtenerMetaSolicitud(peticion))); }
export async function manejadorRestablecerContrasena(peticion: SolicitudAutenticada, respuesta: Response) { respuesta.json(await servicioAdmin.restablecerContrasenaUsuario(peticion.params.id, peticion.user!.id, obtenerMetaSolicitud(peticion))); }

export async function manejadorListarEventosLogin(peticion: Request, respuesta: Response) {
  const { pagina, limite } = esquemaPaginacion.parse(peticion.query);
  respuesta.json(await servicioAdmin.listarEventosLogin({ resultado: strParam(peticion.query, "resultado"), correo: strParam(peticion.query, "correo"), ip: strParam(peticion.query, "ip"), desde: strParam(peticion.query, "desde"), hasta: strParam(peticion.query, "hasta"), pagina, limite }));
}
export async function manejadorListarAuditoria(peticion: Request, respuesta: Response) {
  const { pagina, limite } = esquemaPaginacion.parse(peticion.query);
  respuesta.json(await servicioAdmin.listarAuditoriaGlobal({ categoria: strParam(peticion.query, "categoria"), busqueda: strParam(peticion.query, "busqueda"), ip: strParam(peticion.query, "ip"), desde: strParam(peticion.query, "desde"), hasta: strParam(peticion.query, "hasta"), soloFallidos: strParam(peticion.query, "soloFallidos") === "1", pagina, limite }));
}
export async function manejadorListarTransaccionesGlobal(peticion: Request, respuesta: Response) {
  const { pagina, limite } = esquemaPaginacion.parse(peticion.query);
  respuesta.json(await servicioAdmin.listarTransaccionesGlobal({ tipo: strParam(peticion.query, "tipo"), categoria: strParam(peticion.query, "categoria"), busqueda: strParam(peticion.query, "busqueda"), desde: strParam(peticion.query, "desde"), hasta: strParam(peticion.query, "hasta"), pagina, limite }));
}

const esquemaNota = z.object({ contenido: z.string().trim().min(1).max(2000) });
export async function manejadorCrearNota(peticion: SolicitudAutenticada, respuesta: Response) {
  const { contenido } = esquemaNota.parse(peticion.body);
  respuesta.status(201).json(await servicioAdmin.crearNotaUsuario(peticion.params.id, peticion.user!.id, contenido));
}
export async function manejadorEliminarNota(peticion: SolicitudAutenticada, respuesta: Response) {
  await servicioAdmin.eliminarNotaUsuario(peticion.params.notaId, peticion.user!.id);
  respuesta.status(204).send();
}

export async function manejadorListarCasos(peticion: Request, respuesta: Response) {
  const { pagina, limite } = esquemaPaginacion.parse(peticion.query);
  respuesta.json(await servicioAdmin.listarCasosSeguridad({ estado: strParam(peticion.query, "estado"), prioridad: strParam(peticion.query, "prioridad"), busqueda: strParam(peticion.query, "busqueda"), pagina, limite }));
}
const esquemaCrearCaso = z.object({ categoria: z.enum(["FRAUDE", "CUENTA_COMPROMETIDA", "ACTIVIDAD_SOSPECHOSA", "OTRO"]), prioridad: z.enum(["BAJA", "MEDIA", "ALTA"]).optional(), descripcion: z.string().trim().min(3).max(2000) });
export async function manejadorCrearCaso(peticion: SolicitudAutenticada, respuesta: Response) {
  respuesta.status(201).json(await servicioAdmin.crearCasoSeguridad(peticion.params.id, esquemaCrearCaso.parse(peticion.body), peticion.user!.id));
}
const esquemaActualizarCaso = z.object({ estado: z.enum(["ABIERTO", "EN_REVISION", "CERRADO"]).optional(), prioridad: z.enum(["BAJA", "MEDIA", "ALTA"]).optional(), adminAsignadoId: z.string().uuid().optional().nullable(), resolucion: z.string().trim().max(2000).optional() });
export async function manejadorActualizarCaso(peticion: SolicitudAutenticada, respuesta: Response) {
  respuesta.json(await servicioAdmin.actualizarCasoSeguridad(peticion.params.casoId, esquemaActualizarCaso.parse(peticion.body), peticion.user!.id));
}
export async function manejadorListarAccionesAdmin(peticion: Request, respuesta: Response) {
  const { pagina, limite } = esquemaPaginacion.parse(peticion.query);
  respuesta.json(await servicioAdmin.listarAccionesAdmin({ adminId: strParam(peticion.query, "adminId"), pagina, limite }));
}