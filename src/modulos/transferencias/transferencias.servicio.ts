import { Prisma } from "../../generado/prisma/client";
import { bloquearCuenta, debitarConLimite } from "../seguridad/operaciones.servicio";
import { prisma } from "../../libreria/prisma";
import { ErrorHttp } from "../../intermediarios/manejadorErrores";
import { registrarTransaccion } from "../transacciones/transacciones.servicio";
import { solicitarOtpTransferencia, verificarOtpTransferencia } from "../verificacion/otp.servicio";
import { registrarAuditoria } from "../auditoria/auditoria.servicio";
import type { MetaSolicitud } from "../../libreria/metaSolicitud";

export type EntradaEjecutarTransferencia = {
  payeeId: string;
  amount: number;
  concept: string;
  otpCode: string;
};

async function correoActual(idUsuario: string) {
  const usuario = await prisma.user.findUnique({ where: { id: idUsuario, isActive: true }, select: { email: true } });
  if (!usuario) throw new ErrorHttp(404, "Cuenta no encontrada");
  return usuario.email;
}

export async function solicitarTransferencia(idUsuario: string) {
  await solicitarOtpTransferencia(await correoActual(idUsuario));
}

export async function ejecutarTransferencia(idUsuario: string, entrada: EntradaEjecutarTransferencia, metaSolicitud?: MetaSolicitud) {
  // Verificar el código primero significa que uno incorrecto/expirado nunca
  // llega a revelar si la cuenta destino existe o tiene saldo suficiente.
  await verificarOtpTransferencia(await correoActual(idUsuario), entrada.otpCode);

  const beneficiario = await prisma.payee.findFirst({ where: { id: entrada.payeeId, userId: idUsuario } });
  if (!beneficiario) throw new ErrorHttp(404, "Beneficiario no encontrado");

  // Refleja las razones de rechazo reales de un banco (destino
  // cerrado/congelado) en vez de tener éxito en silencio — el saldo del
  // remitente queda intacto.
  if (beneficiario.inactive) {
    await registrarAuditoria({
      userId: idUsuario,
      category: "TRANSFERENCIA",
      action: "transfer_failed_inactive_payee",
      success: false,
      metadata: { payeeId: beneficiario.id, payeeName: beneficiario.name, amount: entrada.amount },
      meta: metaSolicitud,
    });
    throw new ErrorHttp(422, "La cuenta destino está inactiva", {
      reasonCode: "R-3204",
      reasonLabel: "Cuenta destino inactiva",
    });
  }

  const transaccion = await prisma.$transaction(async (tx) => {
    const cuenta = await bloquearCuenta(tx, idUsuario);
    await debitarConLimite(tx, cuenta, new Prisma.Decimal(entrada.amount), "online", metaSolicitud);

    return registrarTransaccion(
      tx,
      idUsuario,
      cuenta.id,
      {
        kind: "DEBIT",
        category: "TRANSFERENCIAS",
        name: beneficiario.name,
        meta: `Transferencia ${beneficiario.bank} ${beneficiario.accountNumber}`,
        amount: entrada.amount,
        icon: "arrow-upward",
        iconBg: "#EDF2F8",
        iconFg: "#133A63",
      },
      {
        title: "Transferencia enviada",
        body: `Enviaste S/ ${entrada.amount.toFixed(2)} a ${beneficiario.name} (${beneficiario.bank}).`,
        icon: "arrow-upward",
        iconBg: "#EDF2F8",
        iconFg: "#133A63",
      }
    );
  });

  await registrarAuditoria({
    userId: idUsuario,
    category: "TRANSFERENCIA",
    action: "transfer_completed",
    metadata: {
      payeeId: beneficiario.id,
      payeeName: beneficiario.name,
      payeeBank: beneficiario.bank,
      amount: entrada.amount,
      concept: entrada.concept,
    },
    meta: metaSolicitud,
  });

  return {
    transactionId: transaccion.id,
    amount: entrada.amount,
    concept: entrada.concept,
    payee: { name: beneficiario.name, bank: beneficiario.bank, accountNumber: beneficiario.accountNumber },
    reference: `NV-${transaccion.id.toUpperCase()}`,
    createdAt: transaccion.createdAt,
  };
}
