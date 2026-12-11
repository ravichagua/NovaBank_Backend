import "dotenv/config";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import type { Prisma } from "@prisma/client";

const USUARIOS = 10;
const MOVIMIENTOS = 60;
const PROVEEDOR = "simulacro-respaldo";
const ICONO = { icon: "receipt", iconBg: "#E8F1FF", iconFg: "#2456A6" };
const DIA_MS = 24 * 60 * 60 * 1000;

function prepararMovimientos(accountId: string, fecha: number): Prisma.TransactionCreateManyInput[] {
  return Array.from({ length: MOVIMIENTOS }, (_, indice) => {
    const ingreso = indice % 5 === 0;
    return {
      accountId,
      kind: ingreso ? "CREDIT" : "DEBIT",
      category: ingreso ? "INGRESOS" : "COMPRAS",
      name: ingreso ? "Ingreso de prueba" : "Compra de prueba",
      meta: `Simulacro de respaldo · movimiento ${indice + 1}`,
      amount: ingreso ? 120 : 15 + (indice % 20),
      createdAt: new Date(fecha - (MOVIMIENTOS - indice) * DIA_MS),
      ...ICONO,
    };
  });
}

async function main() {
  const lote = Number(process.env.BACKUP_SEED_BATCH ?? "1");
  if (!Number.isSafeInteger(lote) || lote < 1 || lote > 1000) {
    throw new Error("BACKUP_SEED_BATCH debe ser un número entero entre 1 y 1000.");
  }
  const destino = process.env.BACKUP_SEED_DATABASE_URL;
  if (!destino) throw new Error("Define BACKUP_SEED_DATABASE_URL con la conexión de la rama de pruebas.");
  if (!/^[a-f0-9]{64}$/i.test(process.env.ENCRYPTION_KEY ?? "")) {
    throw new Error("Configura la ENCRYPTION_KEY de la rama de pruebas con 64 caracteres hexadecimales.");
  }
  process.env.DATABASE_URL = destino;

  const { prisma } = await import("../libreria/prisma");
  try {
    const { crearCuentaParaUsuario } = await import("../modulos/cuenta/cuenta.servicio");
    const passwordHash = await bcrypt.hash(randomBytes(32).toString("hex"), 10);
    const fecha = Date.now();
    const resultados = await prisma.$transaction(async (db) => {
      await db.biller.upsert({
        where: { key: PROVEEDOR },
        update: {},
        create: {
          key: PROVEEDOR,
          name: "Proveedor ficticio de energía",
          category: "LUZ",
          fieldLabel: "Número de suministro",
          fieldPlaceholder: "Ej. SIM-01",
          ...ICONO,
        },
      });

      const creados: { id: string; correo: string; insertado: boolean }[] = [];
      for (let indice = 1; indice <= USUARIOS; indice++) {
        const numero = String((lote - 1) * USUARIOS + indice).padStart(2, "0");
        const correo = `nova-respaldo-${numero}@example.invalid`;
        const existente = await db.user.findUnique({ where: { email: correo }, select: { id: true } });
        if (existente) {
          creados.push({ id: existente.id, correo, insertado: false });
          continue;
        }

        const usuario = await db.user.create({
          data: { email: correo, fullName: `Usuario ficticio ${numero}`, passwordHash },
        });
        const cuenta = await crearCuentaParaUsuario(db, usuario.id);
        const movimientos = prepararMovimientos(cuenta.id, fecha);
        const saldo = movimientos.reduce(
          (actual, movimiento) => actual + Number(movimiento.amount) * (movimiento.kind === "CREDIT" ? 1 : -1),
          Number(cuenta.availableBalance),
        );
        await db.transaction.createMany({ data: movimientos });
        await db.account.update({ where: { id: cuenta.id }, data: { availableBalance: saldo } });
        await db.notification.createMany({
          data: ["Cuenta ficticia creada", "Historial de prueba disponible"].map((title) => ({
            userId: usuario.id, title, body: "Registro generado para el simulacro de respaldo.", ...ICONO,
          })),
        });
        await db.payee.create({
          data: {
            userId: usuario.id,
            name: `Beneficiario ficticio ${numero}`,
            bank: "Banco de prueba",
            accountNumber: `0000000000${numero}`,
            initials: "BF",
          },
        });
        await db.bill.create({
          data: {
            userId: usuario.id,
            billerKey: PROVEEDOR,
            supplyNumber: `SIM-${numero}`,
            name: "Recibo ficticio de energía",
            meta: "Simulacro de respaldo",
            icon: ICONO.icon,
            amount: 48 + indice,
            dueDate: new Date(fecha + 15 * DIA_MS),
          },
        });
        creados.push({ id: usuario.id, correo, insertado: true });
      }
      return creados;
    }, { timeout: 90_000 });
    console.table(resultados);
    const nuevos = resultados.filter(({ insertado }) => insertado).length;
    console.log(`Lote ${lote}: ${nuevos} usuarios y cuentas, ${nuevos * MOVIMIENTOS} movimientos insertados.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "No se pudo cargar el conjunto de pruebas.");
  process.exitCode = 1;
});
