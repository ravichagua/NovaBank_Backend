import { randomBytes } from "node:crypto";
import { Prisma, type Account, type Withdrawal } from "../../generado/prisma/client";
import { ErrorHttp } from "../../intermediarios/manejadorErrores";
import type { MetaSolicitud } from "../../libreria/metaSolicitud";
import { prisma } from "../../libreria/prisma";
import { bloquearCuenta, debitarConLimite } from "../seguridad/operaciones.servicio";

const vigencia = 20 * 60 * 1000;

function retiroPublico(retiro: Withdrawal) {
  return { id: retiro.id, code: retiro.code, amount: Number(retiro.amount), expiresAt: retiro.expiresAt };
}

async function liberar(tx: Prisma.TransactionClient, cuenta: Account, monto: Prisma.Decimal) {
  return tx.account.update({
    where: { id: cuenta.id },
    data: { availableBalance: { increment: monto }, heldBalance: { decrement: monto } },
  });
}

async function liberarVencidos(tx: Prisma.TransactionClient, cuenta: Account, ahora: Date) {
  const vencidos = await tx.withdrawal.updateManyAndReturn({
    where: { accountId: cuenta.id, cancelledAt: null, expiresAt: { lte: ahora } },
    data: { cancelledAt: ahora },
    select: { amount: true },
  });
  if (!vencidos.length) return cuenta;
  const total = vencidos.reduce((suma, retiro) => suma.plus(retiro.amount), new Prisma.Decimal(0));
  return liberar(tx, cuenta, total);
}

export async function actualizarReservasVencidas(cuenta: Account) {
  if (Number(cuenta.heldBalance) === 0) return cuenta;
  return prisma.$transaction(async (tx) => {
    const actual = await bloquearCuenta(tx, cuenta.userId);
    return liberarVencidos(tx, actual, new Date());
  });
}

export async function crearRetiro(userId: string, amount: number, meta: MetaSolicitud) {
  return prisma.$transaction(async (tx) => {
    const ahora = new Date();
    const cuenta = await liberarVencidos(tx, await bloquearCuenta(tx, userId), ahora);
    await debitarConLimite(tx, cuenta, new Prisma.Decimal(amount), "atm", meta);
    const retiro = await tx.withdrawal.create({
      data: { userId, accountId: cuenta.id, amount, code: randomBytes(12).toString("hex"), expiresAt: new Date(ahora.getTime() + vigencia) },
    });
    return retiroPublico(retiro);
  });
}

export async function cancelarRetiro(userId: string, id: string) {
  await prisma.$transaction(async (tx) => {
    const cuenta = await bloquearCuenta(tx, userId);
    const retiro = await tx.withdrawal.findUnique({ where: { id, userId, accountId: cuenta.id } });
    if (!retiro) throw new ErrorHttp(404, "Retiro no encontrado");
    if (retiro.cancelledAt) return;
    await tx.withdrawal.update({ where: { id }, data: { cancelledAt: new Date() } });
    await liberar(tx, cuenta, retiro.amount);
  });
}

export async function renovarRetiro(userId: string, id: string) {
  return prisma.$transaction(async (tx) => {
    const ahora = new Date();
    const cuenta = await bloquearCuenta(tx, userId);
    const retiro = await tx.withdrawal.findUnique({ where: { id, userId, accountId: cuenta.id } });
    if (!retiro) throw new ErrorHttp(404, "Retiro no encontrado");
    if (retiro.cancelledAt || retiro.expiresAt <= ahora) throw new ErrorHttp(409, "El retiro ya no está vigente");

    const renovado = await tx.withdrawal.update({
      where: { id },
      data: { code: randomBytes(12).toString("hex"), expiresAt: new Date(ahora.getTime() + vigencia) },
    });
    return retiroPublico(renovado);
  });
}
