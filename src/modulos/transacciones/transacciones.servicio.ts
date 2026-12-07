import { Prisma, type Transaction, TransactionCategory, TransactionKind } from "../../generado/prisma/client";
import { ErrorHttp } from "../../intermediarios/manejadorErrores";
import { inicioDiasLima } from "../../libreria/fechasLima";
import { prisma } from "../../libreria/prisma";

type Db = typeof prisma | Prisma.TransactionClient;

export type NuevaEntradaTransaccion = {
  kind: TransactionKind;
  category: TransactionCategory;
  name: string;
  meta: string;
  amount: number;
  icon: string;
  iconBg: string;
  iconFg: string;
};

export async function registrarTransaccion(
  db: Db,
  idUsuario: string,
  idCuenta: string,
  entrada: NuevaEntradaTransaccion,
  notificacion?: { title: string; body: string; icon?: string; iconBg?: string; iconFg?: string } | null
) {
  const transaccion = await db.transaction.create({
    data: {
      accountId: idCuenta,
      kind: entrada.kind,
      category: entrada.category,
      name: entrada.name,
      meta: entrada.meta,
      amount: entrada.amount,
      icon: entrada.icon,
      iconBg: entrada.iconBg,
      iconFg: entrada.iconFg,
    },
  });
  if (notificacion) {
    await db.notification.create({
      data: {
        userId: idUsuario,
        title: notificacion.title,
        body: notificacion.body,
        icon: notificacion.icon ?? "notifications",
        iconBg: notificacion.iconBg ?? "#EDF2F8",
        iconFg: notificacion.iconFg ?? "#133A63",
      },
    });
  }
  return transaccion;
}

export async function listarTransacciones(idUsuario: string, limite = 50) {
  const cuenta = await prisma.account.findUnique({ where: { userId: idUsuario } });
  if (!cuenta) return [];

  const elementos = await prisma.transaction.findMany({
    where: { accountId: cuenta.id },
    orderBy: { createdAt: "desc" },
    take: limite,
  });

  return elementos.map(transaccionPublica);
}

function transaccionPublica(t: Transaction) {
  return {
    id: t.id,
    name: t.name,
    meta: t.meta,
    amount: Number(t.amount),
    kind: t.kind.toLowerCase() as "credit" | "debit",
    category: t.category.toLowerCase(),
    icon: t.icon,
    iconBg: t.iconBg,
    iconFg: t.iconFg,
    createdAt: t.createdAt,
  };
}

export type Periodo = "7d" | "30d" | "90d" | "all";

const dias: Record<Exclude<Periodo, "all">, number> = { "7d": 7, "30d": 30, "90d": 90 };

function fechaDesde(periodo: Periodo) {
  return periodo === "all" ? undefined : inicioDiasLima(dias[periodo]);
}

export async function paginaTransacciones(userId: string, periodo: Periodo, limite: number, cursor?: string) {
  const cuenta = await prisma.account.findUnique({ where: { userId }, select: { id: true } });
  if (!cuenta) return { items: [], nextCursor: null };

  const desde = fechaDesde(periodo);
  const filtro: Prisma.TransactionWhereInput = {
    accountId: cuenta.id,
    ...(desde ? { createdAt: { gte: desde } } : {}),
  };
  if (cursor) {
    const ubicacion = await prisma.transaction.findFirst({ where: { ...filtro, id: cursor }, select: { id: true } });
    if (!ubicacion) throw new ErrorHttp(400, "El cursor no corresponde a este historial");
  }

  const resultados = await prisma.transaction.findMany({
    where: filtro,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limite + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });
  const items = resultados.slice(0, limite).map(transaccionPublica);
  const nextCursor = resultados.length > limite ? items[items.length - 1].id : null;
  return { items, nextCursor };
}

export async function resumenGastos(userId: string, periodo: Periodo) {
  const desde = fechaDesde(periodo);
  const categorias = await prisma.transaction.groupBy({
    by: ["category"],
    where: {
      account: { userId },
      kind: "DEBIT",
      ...(desde ? { createdAt: { gte: desde } } : {}),
    },
    _sum: { amount: true },
    _count: { _all: true },
  });

  const total = categorias.reduce((suma, fila) => suma.plus(fila._sum.amount ?? 0), new Prisma.Decimal(0));
  const items = categorias.map((fila) => ({
    category: fila.category.toLowerCase(),
    amount: Number(fila._sum.amount),
    count: fila._count._all,
  })).sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category));

  return { items, total: Number(total), count: items.reduce((suma, fila) => suma + fila.count, 0) };
}
