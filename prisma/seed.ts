import type { BillerCategory } from "../src/generado/prisma/client";
import { prisma } from "../src/libreria/prisma";

const catalogo: Array<{ key: string; name: string; category: BillerCategory; icon: string; amount: number }> = [
  { key: "luz-demo", name: "Electricidad (demo)", category: "LUZ", icon: "bolt", amount: 83.50 },
  { key: "agua-demo", name: "Agua (demo)", category: "AGUA", icon: "water-drop", amount: 42.80 },
  { key: "gas-demo", name: "Gas (demo)", category: "GAS", icon: "local-fire-department", amount: 26.20 },
  { key: "movil-demo", name: "Telefonía (demo)", category: "MOVIL", icon: "smartphone", amount: 49.90 },
  { key: "cable-demo", name: "Internet y cable (demo)", category: "CABLE", icon: "wifi", amount: 0 },
];

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Las semillas de NovaBank contienen proveedores ficticios para desarrollo.");
  }

  const dueDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
  await prisma.$transaction(async (tx) => {
    for (const { amount, ...proveedor } of catalogo) {
      const entrada = {
        ...proveedor,
        iconBg: "#EDF2F8",
        iconFg: "#133A63",
        fieldLabel: "Número de suministro",
        fieldPlaceholder: "10000001",
      };
      await tx.biller.upsert({ where: { key: proveedor.key }, create: entrada, update: entrada });
      await tx.demoSupply.upsert({
        where: { billerKey_supplyNumber: { billerKey: proveedor.key, supplyNumber: "10000001" } },
        create: { billerKey: proveedor.key, supplyNumber: "10000001", amount, dueDate },
        update: {},
      });
    }
  });
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
