import { Prisma } from "@prisma/client";
import { prisma } from "../../libreria/prisma";

type Db = typeof prisma | Prisma.TransactionClient;

export type NotificationInput = {
  title: string;
  body: string;
  icon: string;
  iconBg: string;
  iconFg: string;
};

export async function crearNotificacion(db: Db, idUsuario: string, entrada: NotificationInput) {
  return db.notification.create({ data: { userId: idUsuario, ...entrada } });
}

export async function listarNotificaciones(idUsuario: string, limite = 50) {
  return prisma.notification.findMany({ where: { userId: idUsuario }, orderBy: { createdAt: "desc" }, take: limite });
}

export async function marcarTodasLeidas(idUsuario: string) {
  await prisma.notification.updateMany({ where: { userId: idUsuario, unread: true }, data: { unread: false } });
}

export async function marcarLeida(idUsuario: string, id: string) {
  await prisma.notification.updateMany({ where: { id, userId: idUsuario }, data: { unread: false } });
}

export async function eliminarTodas(idUsuario: string) {
  await prisma.notification.deleteMany({ where: { userId: idUsuario } });
}