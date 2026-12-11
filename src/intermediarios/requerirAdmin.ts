import { Response, NextFunction } from "express";
import { prisma } from "../libreria/prisma";
import type { SolicitudAutenticada } from "./requerirAutenticacion";

export async function requerirAdmin(peticion: SolicitudAutenticada, respuesta: Response, siguiente: NextFunction): Promise<void> {
  if (!peticion.user) {
    respuesta.status(401).json({ error: "No autenticado" });
    return;
  }

  try {
    const usuario = await prisma.user.findUnique({
      where: { id: peticion.user.id },
      select: { role: true, isActive: true, deletedAt: true },
    });
    if (!usuario || usuario.role !== "ADMIN" || !usuario.isActive || usuario.deletedAt) {
      respuesta.status(403).json({ error: "No tienes permisos de administrador" });
      return;
    }
    siguiente();
  } catch (error) {
    siguiente(error);
  }
}