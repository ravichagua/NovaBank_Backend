import { Prisma } from "../../generado/prisma/client";
import { bloquearCuenta, debitarConLimite } from "../seguridad/operaciones.servicio";
import { prisma } from "../../libreria/prisma";
import { registrarTransaccion } from "../transacciones/transacciones.servicio";
import type { EntradaPagoQr } from "./qr.validadores";
import { registrarAuditoria } from "../auditoria/auditoria.servicio";
import type { MetaSolicitud } from "../../libreria/metaSolicitud";

export async function pagarQr(idUsuario: string, entrada: EntradaPagoQr, metaSolicitud?: MetaSolicitud) {
  const usuario = await prisma.user.findUniqueOrThrow({ where: { id: idUsuario }, select: { alertPurchase: true } });
  const transaccion = await prisma.$transaction(async (tx) => {
    const cuenta = await bloquearCuenta(tx, idUsuario);
    await debitarConLimite(tx, cuenta, new Prisma.Decimal(entrada.amount), "online", metaSolicitud);
    return registrarTransaccion(
      tx,
      idUsuario,
      cuenta.id,
      {
        kind: "DEBIT",
        category: "QR",
        name: entrada.merchant,
        meta: "Pago QR",
        amount: entrada.amount,
        icon: "qr-code-2",
        iconBg: "#FFF1E8",
        iconFg: "#D2691E",
      },
      usuario.alertPurchase
        ? {
            title: "Pago con QR",
            body: `Pagaste S/ ${entrada.amount.toFixed(2)} a ${entrada.merchant}.`,
            icon: "qr-code-2",
            iconBg: "#FFF1E8",
            iconFg: "#D2691E",
          }
        : null
    );
  });

  await registrarAuditoria({
    userId: idUsuario,
    category: "QR",
    action: "qr_payment_completed",
    metadata: { merchant: entrada.merchant, amount: entrada.amount },
    meta: metaSolicitud,
  });

  return { transactionId: transaccion.id, merchant: entrada.merchant, amount: entrada.amount, createdAt: transaccion.createdAt };
}
