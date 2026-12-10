import { Prisma } from "@prisma/client";
import { prisma } from "../../libreria/prisma";
import { ErrorHttp } from "../../intermediarios/manejadorErrores";
import { registrarTransaccion } from "../transacciones/transacciones.servicio";
import { registrarAuditoria } from "../auditoria/auditoria.servicio";
import type { MetaSolicitud } from "../../libreria/metaSolicitud";

type Db = typeof prisma | Prisma.TransactionClient;

export async function obtenerCatalogo() {
  const billers = await prisma.biller.findMany({ where: { active: true }, orderBy: [{ category: "asc" }, { name: "asc" }] });
  return billers.map((biller) => ({ ...biller, category: biller.category.toLowerCase() }));
}

const afiliacionesIniciales = [
  { billerKey: "luz-del-sur", supplyNumber: "0084 2210" },
  { billerKey: "sedapal", supplyNumber: "0021 8842" },
  { billerKey: "claro-movil", supplyNumber: "987 214 550" },
];
const cicloMs = 30 * 24 * 60 * 60 * 1000;

function hashDeString(texto: string): number {
  let hash = 0;
  for (let indice = 0; indice < texto.length; indice++) hash = (hash * 31 + texto.charCodeAt(indice)) >>> 0;
  return hash;
}

function derivarEstadoRecibo(claveProveedor: string, semilla: string) {
  const hash = hashDeString(`${claveProveedor}:${semilla}`);
  return {
    alDia: hash % 5 === 0,
    monto: Math.round((25 + (hash % 20000) / 100) * 100) / 100,
    diasParaVencer: 5 + (hash % 21),
  };
}

function aReciboPublico<T extends { amount: Prisma.Decimal }>(recibo: T): Omit<T, "amount"> & { amount: number } {
  return { ...recibo, amount: Number(recibo.amount) };
}

async function buscarProveedor(clave: string) {
  return prisma.biller.findUnique({ where: { key: clave, active: true } });
}

async function crearAfiliacion(db: Db, usuarioId: string, proveedor: { key: string; name: string; icon: string; fieldLabel: string }, supplyNumber: string) {
  const { alDia, monto, diasParaVencer } = derivarEstadoRecibo(proveedor.key, supplyNumber);
  return db.bill.create({
    data: {
      userId: usuarioId,
      billerKey: proveedor.key,
      supplyNumber,
      name: proveedor.name,
      meta: `${proveedor.fieldLabel} ${supplyNumber}`,
      icon: proveedor.icon,
      amount: monto,
      dueDate: new Date(Date.now() + diasParaVencer * 24 * 60 * 60 * 1000),
      paid: alDia,
      paidAt: alDia ? new Date() : null,
    },
  });
}

export async function sembrarRecibosPorDefecto(db: Db, usuarioId: string) {
  for (const afiliacion of afiliacionesIniciales) {
    const biller = await buscarProveedor(afiliacion.billerKey);
    if (biller) await crearAfiliacion(db, usuarioId, biller, afiliacion.supplyNumber);
  }
}

export async function afiliarServicio(usuarioId: string, billerKey: string, numeroCrudo: string, meta?: MetaSolicitud) {
  const biller = await buscarProveedor(billerKey);
  if (!biller) throw new ErrorHttp(404, "Servicio no encontrado en el catálogo");
  const supplyNumber = numeroCrudo.trim();
  if (!supplyNumber) throw new ErrorHttp(400, "Ingresa el dato solicitado");

  const existente = await prisma.bill.findUnique({ where: { userId_billerKey_supplyNumber: { userId: usuarioId, billerKey, supplyNumber } } });
  if (existente) return aReciboPublico(existente);

  const creado = await crearAfiliacion(prisma, usuarioId, biller, supplyNumber);
  await registrarAuditoria({ userId: usuarioId, category: "PAGO_SERVICIO", action: "bill_affiliated", metadata: { billId: creado.id, billerKey, billerName: biller.name, supplyNumber }, meta });
  return aReciboPublico(creado);
}

export async function listarRecibos(usuarioId: string) {
  const recibos = await prisma.bill.findMany({ where: { userId: usuarioId }, orderBy: [{ paid: "asc" }, { dueDate: "asc" }] });
  const ahora = Date.now();
  const actualizados = await Promise.all(recibos.map(async (recibo) => {
    if (recibo.suspended) return recibo;
    if (recibo.paid && recibo.paidAt && ahora - recibo.paidAt.getTime() >= cicloMs) {
      const { monto, diasParaVencer } = derivarEstadoRecibo(recibo.billerKey, `${recibo.supplyNumber}:${recibo.paidAt.getTime()}`);
      return prisma.bill.update({
        where: { id: recibo.id },
        data: { paid: false, paidAt: null, amount: monto, dueDate: new Date(ahora + diasParaVencer * 24 * 60 * 60 * 1000) },
      });
    }
    return recibo;
  }));
  return actualizados.map(aReciboPublico);
}

export async function pagarRecibo(usuarioId: string, reciboId: string, meta?: MetaSolicitud) {
  const recibo = await prisma.bill.findFirst({ where: { id: reciboId, userId: usuarioId } });
  if (!recibo) throw new ErrorHttp(404, "Servicio no encontrado");
  if (recibo.suspended) throw new ErrorHttp(409, "Este servicio está suspendido, reactívalo para pagarlo");
  if (recibo.paid) throw new ErrorHttp(409, "Este servicio ya fue pagado");

  const [cuenta, usuario] = await Promise.all([
    prisma.account.findUnique({ where: { userId: usuarioId } }),
    prisma.user.findUniqueOrThrow({ where: { id: usuarioId } }),
  ]);
  if (!cuenta) throw new ErrorHttp(404, "Cuenta no encontrada");
  const monto = Number(recibo.amount);
  if (Number(cuenta.availableBalance) < monto) {
    await registrarAuditoria({ userId: usuarioId, category: "PAGO_SERVICIO", action: "bill_payment_failed_insufficient_balance", success: false, metadata: { billId: recibo.id, billerKey: recibo.billerKey, amount: monto }, meta });
    throw new ErrorHttp(400, "Saldo insuficiente");
  }

  await prisma.$transaction(async (tx) => {
    await tx.account.update({ where: { userId: usuarioId }, data: { availableBalance: { decrement: monto } } });
    await tx.bill.update({ where: { id: recibo.id }, data: { paid: true, paidAt: new Date() } });
    await registrarTransaccion(tx, usuarioId, cuenta.id, {
      kind: "DEBIT",
      category: "SERVICIOS",
      name: recibo.name,
      meta: "Pago de servicio",
      amount: monto,
      icon: recibo.icon,
      iconBg: "#FFF9EC",
      iconFg: "#B07D07",
    }, usuario.alertPurchase ? {
      title: "Servicio pagado",
      body: `Pagaste ${recibo.name} por S/ ${monto.toFixed(2)}.`,
      icon: recibo.icon,
      iconBg: "#FFF9EC",
      iconFg: "#B07D07",
    } : null);
  });
  await registrarAuditoria({ userId: usuarioId, category: "PAGO_SERVICIO", action: "bill_paid", metadata: { billId: recibo.id, billerKey: recibo.billerKey, amount: monto }, meta });
}

async function actualizarSuspension(usuarioId: string, reciboId: string, suspended: boolean, meta?: MetaSolicitud) {
  const recibo = await prisma.bill.findFirst({ where: { id: reciboId, userId: usuarioId } });
  if (!recibo) throw new ErrorHttp(404, "Servicio no encontrado");
  if (recibo.suspended === suspended) throw new ErrorHttp(409, suspended ? "Este servicio ya está suspendido" : "Este servicio no está suspendido");
  const actualizado = await prisma.bill.update({ where: { id: recibo.id }, data: { suspended } });
  await registrarAuditoria({ userId: usuarioId, category: "PAGO_SERVICIO", action: suspended ? "bill_suspended" : "bill_resumed", metadata: { billId: recibo.id, billerKey: recibo.billerKey }, meta });
  return aReciboPublico(actualizado);
}

export const suspenderServicio = (usuarioId: string, reciboId: string, meta?: MetaSolicitud) => actualizarSuspension(usuarioId, reciboId, true, meta);
export const reanudarServicio = (usuarioId: string, reciboId: string, meta?: MetaSolicitud) => actualizarSuspension(usuarioId, reciboId, false, meta);