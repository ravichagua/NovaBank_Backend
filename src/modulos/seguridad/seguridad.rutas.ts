import { Router } from "express";
import { z } from "zod";
import { ErrorHttp } from "../../intermediarios/manejadorErrores";
import { profileLimiter } from "../../intermediarios/limiteTasa";
import { requerirAutenticacion, type SolicitudAutenticada } from "../../intermediarios/requerirAutenticacion";
import { hashearToken } from "../../libreria/jwt";
import { asyncHandler } from "../../libreria/manejadorAsincrono";
import { obtenerMetaSolicitud } from "../../libreria/metaSolicitud";
import { prisma } from "../../libreria/prisma";
import { registrarAuditoria } from "../auditoria/auditoria.servicio";

const limite = z.number().min(0).max(10000).multipleOf(0.01);
const limites = z.object({ limitOnline: limite, limitAtm: limite, geoPeru: z.boolean(), geoIntl: z.boolean() }).strict();
const alertas = z.object({ compra: z.boolean(), retiro: z.boolean(), login: z.boolean(), promo: z.boolean() }).strict();
const camposLimites = { limitOnline: true, limitAtm: true, geoPeru: true, geoIntl: true } as const;
const camposAlertas = { alertPurchase: true, alertWithdraw: true, alertLogin: true, alertPromo: true } as const;
const token = z.object({ refreshToken: z.string().min(1).max(256) });

export const securityRouter = Router();
securityRouter.use(requerirAutenticacion);

function respuestaLimites(cuenta: { limitOnline: unknown; limitAtm: unknown; geoPeru: boolean; geoIntl: boolean }) {
  return { limitOnline: Number(cuenta.limitOnline), limitAtm: Number(cuenta.limitAtm), geoPeru: cuenta.geoPeru, geoIntl: cuenta.geoIntl };
}

function respuestaAlertas(usuario: { alertPurchase: boolean; alertWithdraw: boolean; alertLogin: boolean; alertPromo: boolean }) {
  return { compra: usuario.alertPurchase, retiro: usuario.alertWithdraw, login: usuario.alertLogin, promo: usuario.alertPromo };
}

securityRouter.get("/limits", asyncHandler(async (req: SolicitudAutenticada, res) => {
  const cuenta = await prisma.account.findUnique({ where: { userId: req.user!.id }, select: camposLimites });
  if (!cuenta) throw new ErrorHttp(404, "Cuenta no encontrada");
  res.json(respuestaLimites(cuenta));
}));

securityRouter.put("/limits", profileLimiter, asyncHandler(async (req: SolicitudAutenticada, res) => {
  const cambios = limites.parse(req.body);
  const userId = req.user!.id;
  const [cuenta] = await prisma.account.updateManyAndReturn({ where: { userId }, data: cambios, select: camposLimites });
  if (!cuenta) throw new ErrorHttp(404, "Cuenta no encontrada");
  await registrarAuditoria({ userId, category: "TARJETA", action: "security_limits_updated", metadata: cambios, meta: obtenerMetaSolicitud(req) });
  res.json(respuestaLimites(cuenta));
}));

securityRouter.get("/alerts", asyncHandler(async (req: SolicitudAutenticada, res) => {
  const usuario = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id }, select: camposAlertas });
  res.json(respuestaAlertas(usuario));
}));

securityRouter.put("/alerts", profileLimiter, asyncHandler(async (req: SolicitudAutenticada, res) => {
  const { compra, retiro, login, promo } = alertas.parse(req.body);
  const usuario = await prisma.user.update({
    where: { id: req.user!.id },
    data: { alertPurchase: compra, alertWithdraw: retiro, alertLogin: login, alertPromo: promo },
    select: camposAlertas,
  });
  res.json(respuestaAlertas(usuario));
}));

securityRouter.post("/sessions", asyncHandler(async (req: SolicitudAutenticada, res) => {
  const hash = hashearToken(token.parse(req.body).refreshToken);
  const sesiones = await prisma.refreshToken.findMany({
    where: { userId: req.user!.id, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
    select: { id: true, ip: true, createdAt: true, userAgent: true, tokenHash: true },
  });
  res.json({
    items: sesiones.map(({ id, ip, createdAt, userAgent, tokenHash }) => ({
      id, ip, createdAt, device: userAgent ?? "Dispositivo desconocido", current: tokenHash === hash,
    })),
  });
}));

securityRouter.delete("/sessions/:id", profileLimiter, asyncHandler(async (req: SolicitudAutenticada, res) => {
  const ahora = new Date();
  const resultado = await prisma.refreshToken.updateMany({
    where: { id: req.params.id, userId: req.user!.id, revokedAt: null, expiresAt: { gt: ahora } },
    data: { revokedAt: ahora },
  });
  if (!resultado.count) throw new ErrorHttp(404, "Sesión no encontrada");
  res.status(204).end();
}));

securityRouter.post("/sessions/revoke-others", profileLimiter, asyncHandler(async (req: SolicitudAutenticada, res) => {
  const ahora = new Date();
  const userId = req.user!.id;
  const hash = hashearToken(token.parse(req.body).refreshToken);
  await prisma.$transaction(async (tx) => {
    const vigentes = { userId, revokedAt: null, expiresAt: { gt: ahora } };
    const actual = await tx.refreshToken.findFirst({ where: { ...vigentes, tokenHash: hash }, select: { id: true } });
    if (!actual) throw new ErrorHttp(401, "Sesión actual no válida");
    await tx.refreshToken.updateMany({ where: { ...vigentes, id: { not: actual.id } }, data: { revokedAt: ahora } });
  });
  res.status(204).end();
}));
