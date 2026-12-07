import { Prisma, type Account, type TransactionCategory } from "../../generado/prisma/client";
import { env } from "../../configuracion/entorno";
import { ErrorHttp } from "../../intermediarios/manejadorErrores";
import type { MetaSolicitud } from "../../libreria/metaSolicitud";

const operacionesEnLinea: TransactionCategory[] = ["COMPRAS", "TRANSFERENCIAS", "QR", "SERVICIOS"];

export async function bloquearCuenta(tx: Prisma.TransactionClient, userId: string) {
  const [fila] = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM cuentas WHERE usuario_id = ${userId} FOR UPDATE
  `;
  if (!fila) throw new ErrorHttp(404, "Cuenta no encontrada");
  return tx.account.findUniqueOrThrow({ where: { id: fila.id } });
}

export async function debitarConLimite(
  tx: Prisma.TransactionClient,
  cuenta: Account,
  monto: Prisma.Decimal,
  canal: "online" | "atm",
  meta?: MetaSolicitud
) {
  const pais = meta?.country;
  if (!pais && env.isProduction) throw new ErrorHttp(403, "No pudimos verificar la ubicación de la operación");
  const zonaPermitida = pais && pais !== "PE" ? cuenta.geoIntl : cuenta.geoPeru;
  if (!zonaPermitida) throw new ErrorHttp(403, "La ubicación está bloqueada en tus preferencias de seguridad");
  if (cuenta.cardBlocked) throw new ErrorHttp(403, "La tarjeta está bloqueada");
  if (monto.lte(0) || monto.decimalPlaces() > 2) throw new ErrorHttp(400, "Monto inválido");
  if (cuenta.availableBalance.lt(monto)) throw new ErrorHttp(400, "Saldo insuficiente");

  // El bloqueo de la cuenta abarca la suma, el débito y el registro del movimiento.
  const ahora = new Date();
  const desde = new Date(ahora.getTime() - 24 * 60 * 60 * 1000);
  const limite = canal === "online" ? cuenta.limitOnline : cuenta.limitAtm;
  const consumido = await tx.transaction.aggregate({
    where: {
      accountId: cuenta.id,
      category: { in: canal === "online" ? operacionesEnLinea : ["RETIROS"] },
      kind: "DEBIT",
      createdAt: { gte: desde },
    },
    _sum: { amount: true },
  });
  const reservas = canal === "atm" ? await tx.withdrawal.aggregate({
    where: { accountId: cuenta.id, cancelledAt: null, expiresAt: { gt: ahora } },
    _sum: { amount: true },
  }) : null;
  const total = new Prisma.Decimal(consumido._sum.amount ?? 0).plus(reservas?._sum.amount ?? 0).plus(monto);
  if (total.gt(limite)) {
    throw new ErrorHttp(422, "Superaste tu límite diario", {
      reasonCode: "R-LIMIT",
      reasonLabel: `Límite diario de S/ ${limite.toFixed(2)} superado`,
    });
  }

  await tx.account.update({
    where: { id: cuenta.id },
    data: {
      availableBalance: { decrement: monto },
      ...(canal === "atm" ? { heldBalance: { increment: monto } } : {}),
    },
  });
}
