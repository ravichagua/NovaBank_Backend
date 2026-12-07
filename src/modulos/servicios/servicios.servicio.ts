import { Prisma, type Bill } from "../../generado/prisma/client";
import { ErrorHttp } from "../../intermediarios/manejadorErrores";
import { type MetaSolicitud } from "../../libreria/metaSolicitud";
import { prisma } from "../../libreria/prisma";
import { debitarConLimite, bloquearCuenta } from "../seguridad/operaciones.servicio";
import { registrarTransaccion } from "../transacciones/transacciones.servicio";

function reciboPublico(recibo: Bill) {
  const { id, billerKey, supplyNumber, name, meta, icon, amount, dueDate, consumption, paid, suspended } = recibo;
  return { id, billerKey, supplyNumber, name, meta, icon, amount: Number(amount), dueDate, consumption, paid, suspended };
}

export async function listarProveedores(busqueda?: string) {
  const normalizar = (texto: string) => texto.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es");
  const consulta = normalizar(busqueda ?? "");
  const proveedores = await prisma.biller.findMany({
    where: { active: true },
    orderBy: [{ name: "asc" }, { key: "asc" }],
    select: { key: true, name: true, category: true, icon: true, iconBg: true, iconFg: true, fieldLabel: true, fieldPlaceholder: true },
  });
  return proveedores.filter(({ name }) => normalizar(name).includes(consulta))
    .map((proveedor) => ({ ...proveedor, category: proveedor.category.toLowerCase() }));
}

export async function listarRecibos(userId: string) {
  const recibos = await prisma.bill.findMany({ where: { userId }, orderBy: [{ paid: "asc" }, { dueDate: "asc" }, { id: "asc" }] });
  return recibos.map(reciboPublico);
}

export async function afiliar(userId: string, billerKey: string, supplyNumber: string) {
  const clave = { userId, billerKey, supplyNumber };
  const existente = await prisma.bill.findUnique({ where: { userId_billerKey_supplyNumber: clave } });
  if (existente) return reciboPublico(existente);

  const suministro = await prisma.demoSupply.findFirst({
    where: { billerKey, supplyNumber, biller: { active: true } },
    include: { biller: true },
  });
  if (!suministro) throw new ErrorHttp(404, "No se encontró el suministro para este proveedor");

  try {
    const recibo = await prisma.bill.create({
      data: {
        ...clave,
        name: suministro.biller.name,
        meta: `Suministro ${supplyNumber}`,
        icon: suministro.biller.icon,
        amount: suministro.amount,
        dueDate: suministro.dueDate,
        consumption: suministro.consumption,
        paid: suministro.amount.isZero(),
      },
    });
    return reciboPublico(recibo);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return reciboPublico(await prisma.bill.findUniqueOrThrow({ where: { userId_billerKey_supplyNumber: clave } }));
    }
    throw error;
  }
}

export async function establecerSuspension(userId: string, id: string, suspended: boolean) {
  const recibo = await prisma.bill.updateManyAndReturn({ where: { id, userId }, data: { suspended } });
  if (!recibo.length) throw new ErrorHttp(404, "Servicio no encontrado");
  return reciboPublico(recibo[0]);
}

export async function pagarRecibo(userId: string, id: string, meta: MetaSolicitud) {
  return prisma.$transaction(async (tx) => {
    const recibo = await tx.bill.findUnique({ where: { id, userId } });
    if (!recibo) throw new ErrorHttp(404, "Servicio no encontrado");
    if (recibo.paid) return reciboPublico(recibo);
    if (recibo.suspended) throw new ErrorHttp(409, "Reactiva el servicio antes de pagarlo");

    const cuenta = await bloquearCuenta(tx, userId);
    const cobrado = await tx.bill.updateMany({
      where: { id, userId, paid: false, suspended: false },
      data: { paid: true, paidAt: new Date() },
    });
    if (!cobrado.count) {
      const actual = await tx.bill.findUniqueOrThrow({ where: { id, userId } });
      if (actual.paid) return reciboPublico(actual);
      throw new ErrorHttp(409, "Reactiva el servicio antes de pagarlo");
    }

    await debitarConLimite(tx, cuenta, recibo.amount, "online", meta);
    await registrarTransaccion(tx, userId, cuenta.id, {
      kind: "DEBIT",
      category: "SERVICIOS",
      name: recibo.name,
      meta: recibo.meta,
      amount: Number(recibo.amount),
      icon: recibo.icon,
      iconBg: "#EDF2F8",
      iconFg: "#133A63",
    });
    return reciboPublico({ ...recibo, paid: true });
  });
}
