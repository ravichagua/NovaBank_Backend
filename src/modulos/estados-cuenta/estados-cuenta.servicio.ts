import { randomUUID } from "node:crypto";
import { Prisma, type Transaction } from "../../generado/prisma/client";
import PDFDocument from "pdfkit";
import { ErrorHttp } from "../../intermediarios/manejadorErrores";
import { inicioMesLima } from "../../libreria/fechasLima";
import { prisma } from "../../libreria/prisma";
import { enviarCorreo } from "../verificacion/correo";

const moneda = new Intl.NumberFormat("es-PE", { style: "currency", currency: "PEN" });
const fecha = new Intl.DateTimeFormat("es-PE", { timeZone: "America/Lima" });
const maxMovimientos = 5000;

function generarPdf(periodo: string, cuenta: string, movimientos: Transaction[], password: string) {
  const documento = new PDFDocument({
    pdfVersion: "1.7ext3",
    userPassword: password,
    ownerPassword: randomUUID(),
    margin: 48,
    size: "A4",
    info: { Title: "Estado de cuenta NovaBank" },
  });

  return new Promise<Buffer>((resolve, reject) => {
    const partes: Buffer[] = [];
    documento.on("data", (parte: Buffer) => partes.push(parte));
    documento.once("error", reject);
    documento.once("end", () => resolve(Buffer.concat(partes)));

    documento.fontSize(21).text("NovaBank · Estado de cuenta");
    documento.fontSize(12).text(`Cuenta terminada en ${cuenta.slice(-4)} · ${periodo}`).moveDown();
    let abonos = new Prisma.Decimal(0);
    let cargos = new Prisma.Decimal(0);

    documento.fontSize(10);
    for (const movimiento of movimientos) {
      const signo = movimiento.kind === "CREDIT" ? "+" : "-";
      if (movimiento.kind === "CREDIT") abonos = abonos.plus(movimiento.amount);
      else cargos = cargos.plus(movimiento.amount);
      const nombre = movimiento.name.replace(/[\x00-\x1f\x7f]/g, " ");
      documento.text(`${fecha.format(movimiento.createdAt)}  ${nombre}  ${signo}${moneda.format(Number(movimiento.amount))}`);
    }
    if (!movimientos.length) documento.text("No se registraron movimientos durante este mes.");
    documento.moveDown().fontSize(12);
    documento.text(`Total de abonos: ${moneda.format(Number(abonos))}`);
    documento.text(`Total de cargos: ${moneda.format(Number(cargos))}`);
    documento.end();
  });
}

export async function enviarEstadoCuenta(userId: string, anio: number, mes: number, password: string) {
  const desde = inicioMesLima(anio, mes);
  const hasta = inicioMesLima(anio, mes + 1);
  if (desde.getTime() > Date.now()) throw new ErrorHttp(400, "El mes seleccionado aún no comienza");

  const cuenta = await prisma.account.findUnique({
    where: { userId },
    select: { id: true, accountNumber: true, createdAt: true, user: { select: { email: true } } },
  });
  if (!cuenta) throw new ErrorHttp(404, "Cuenta no encontrada");
  if (hasta <= cuenta.createdAt) throw new ErrorHttp(400, "El mes es anterior a la apertura de la cuenta");

  const movimientos = await prisma.transaction.findMany({
    where: { accountId: cuenta.id, createdAt: { gte: desde, lt: hasta } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: maxMovimientos + 1,
  });
  if (movimientos.length > maxMovimientos) throw new ErrorHttp(422, "El período supera el máximo de movimientos por archivo");

  const periodo = `${anio}-${String(mes).padStart(2, "0")}`;
  const pdf = await generarPdf(periodo, cuenta.accountNumber, movimientos, password);
  await enviarCorreo(
    cuenta.user.email,
    `Estado de cuenta NovaBank · ${periodo}`,
    "<p>Adjuntamos el estado de cuenta que solicitaste en NovaBank. Ábrelo con la contraseña que elegiste.</p>",
    [{ name: `novabank-${periodo}.pdf`, content: pdf.toString("base64") }]
  );
}
