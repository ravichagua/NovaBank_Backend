import { NextFunction, Request, Response } from "express";
import { timingSafeEqual } from "node:crypto";
import { verifyAccessToken } from "../libreria/jwt";
import { env } from "../configuracion/entorno";

export interface SolicitudAutenticada extends Request {
  user?: { id: string; email: string };
}

export function autenticarLecturaDeRendimiento(
  peticion: SolicitudAutenticada,
  respuesta: Response,
  siguiente: NextFunction,
): void {
  const usuario = env.PERFORMANCE_TEST_USER_ID;
  const claveConfigurada = env.PERFORMANCE_TEST_KEY;
  const claveRecibida = peticion.get("X-Performance-Test-Key");
  if (
    env.PERFORMANCE_TEST_MODE === "true" &&
    usuario &&
    claveConfigurada &&
    claveRecibida &&
    peticion.method === "GET" &&
    peticion.headers.authorization === undefined
  ) {
    const esperada = Buffer.from(claveConfigurada);
    const recibida = Buffer.from(claveRecibida);
    if (esperada.length === recibida.length && timingSafeEqual(esperada, recibida)) {
      peticion.user = { id: usuario, email: "rendimiento@example.invalid" };
      siguiente();
      return;
    }
  }

  requerirAutenticacion(peticion, respuesta, siguiente);
}

export function requerirAutenticacion(peticion: SolicitudAutenticada, respuesta: Response, siguiente: NextFunction): void {
  const encabezado = peticion.headers.authorization;
  if (!encabezado?.startsWith("Bearer ")) {
    respuesta.status(401).json({ error: "No autenticado" });
    return;
  }

  try {
    const contenido = verifyAccessToken(encabezado.slice("Bearer ".length));
    peticion.user = { id: contenido.sub, email: contenido.email };
    siguiente();
  } catch {
    respuesta.status(401).json({ error: "Token inválido o expirado" });
  }
}
