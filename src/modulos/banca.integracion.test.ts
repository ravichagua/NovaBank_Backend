import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import request from "supertest";
import { crearApp } from "../aplicacion";
import { cifrar } from "../libreria/criptografia";
import { verificarContrasena } from "../libreria/contrasenas";
import { firmarTokenAcceso } from "../libreria/jwt";
import { prisma } from "../libreria/prisma";
import { enviarCorreo } from "./verificacion/correo";

jest.mock("./verificacion/correo", () => ({ enviarCorreo: jest.fn() }));
const correoSimulado = jest.mocked(enviarCorreo);
const integracion = process.env.RUN_NOVABANK_DATABASE_TESTS === "1" ? describe : describe.skip;

integracion("flujos bancarios por HTTP y PostgreSQL", () => {
  const app = crearApp();
  const sufijo = randomUUID();
  const proveedor = `luz-${sufijo}`;
  const emailA = `a-${sufijo}@example.test`;
  const emailB = `b-${sufijo}@example.test`;
  const emailNuevo = `nuevo-${sufijo}@example.test`;
  const clave = "ClaveInicial1!";
  let a: { id: string; cuenta: string; auth: string };
  let b: { id: string; cuenta: string; auth: string };
  let reciboId: string;

  async function cliente(email: string, inicial: string) {
    const usuario = await prisma.user.create({
      data: {
        email,
        fullName: "Cuenta de prueba",
        passwordHash: await bcrypt.hash(clave, 4),
        account: {
          create: {
            accountNumber: `191-${inicial}-${sufijo}`,
            cci: `${inicial}-${sufijo}`,
            cardNumber: cifrar("4000000000000000"),
            cardCvv: cifrar("123"),
            cardExpiry: "12/30",
            availableBalance: 500,
          },
        },
      },
      include: { account: true },
    });
    return { id: usuario.id, cuenta: usuario.account!.id, auth: `Bearer ${firmarTokenAcceso({ sub: usuario.id, email })}` };
  }

  beforeAll(async () => {
    a = await cliente(emailA, "1");
    b = await cliente(emailB, "2");
    await prisma.biller.create({
      data: {
        key: proveedor, name: "Energía de prueba", category: "LUZ", icon: "bolt",
        iconBg: "#fff", iconFg: "#000", fieldLabel: "Suministro", fieldPlaceholder: "123456",
        demoSupplies: { create: { supplyNumber: "123456", amount: 60, dueDate: new Date(Date.now() + 86_400_000) } },
      },
    });
  });

  afterAll(async () => {
    const emails = [emailA, emailB, emailNuevo];
    await prisma.emailOtp.deleteMany({ where: { email: { in: emails } } });
    await prisma.bloqueoOtp.deleteMany({ where: { correo: { in: emails } } });
    await prisma.auditLog.deleteMany({ where: { userId: { in: [a?.id, b?.id].filter(Boolean) } } });
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await prisma.biller.deleteMany({ where: { key: proveedor } });
    await prisma.$disconnect();
  });

  it("acepta contraseñas bcrypt existentes y las migra a Argon2id al iniciar sesión", async () => {
    const entrada = { email: emailB, password: clave };
    await request(app).post("/api/auth/login").send({ ...entrada, password: "Incorrecta1!" }).expect(401);
    await request(app).post("/api/auth/login").send(entrada).expect(200);
    const { passwordHash } = await prisma.user.findUniqueOrThrow({ where: { id: b.id } });
    expect(passwordHash).toMatch(/^\$argon2id\$/);
    await request(app).post("/api/auth/login").send(entrada).expect(200);
  });

  it("registra navegación únicamente para la cuenta autenticada y limita los campos", async () => {
    const ruta = "/api/audit/events";
    const evento = { action: "screen_view", screen: "Home" };
    await request(app).post(ruta).send({ events: [evento] }).expect(401);
    await request(app).post(ruta).set("Authorization", a.auth).send({ events: [{ ...evento, userId: b.id }] }).expect(400);
    await request(app).post(ruta).set("Authorization", a.auth).send({ events: [{ ...evento, action: "login_success" }] }).expect(400);
    await request(app).post(ruta).set("Authorization", a.auth).send({ events: [evento] }).expect(204);
    expect(await prisma.auditLog.count({ where: { userId: a.id, category: "NAVEGACION", screen: "Home" } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { userId: b.id, category: "NAVEGACION" } })).toBe(0);
  });

  it("administra contactos y aísla los registros entre clientes", async () => {
    await request(app).get("/api/payees").expect(401);
    const contacto = { name: "Contacto Uno", bank: "Banco de prueba", accountNumber: "1234567890" };
    const alta = await request(app).post("/api/payees").set("Authorization", a.auth).send(contacto).expect(201);
    const ruta = `/api/payees/${alta.body.id}`;
    expect(alta.body.userId).toBeUndefined();
    await request(app).put(ruta).set("Authorization", b.auth).send(contacto).expect(404);
    await request(app).delete(ruta).set("Authorization", b.auth).expect(404);
    const cambio = await request(app).put(ruta).set("Authorization", a.auth).send({ ...contacto, name: "Otro Nombre" }).expect(200);
    expect(cambio.body.initials).toBe("ON");
    const lista = await request(app).get("/api/payees").set("Authorization", b.auth).expect(200);
    expect(lista.body.items).toEqual([]);
    await request(app).delete(ruta).set("Authorization", a.auth).expect(204);
  });

  it("busca, afilia, suspende, reactiva y cobra una sola vez ante solicitudes concurrentes", async () => {
    const catalogo = await request(app).get("/api/bills/catalog").query({ q: "ENERGÍA" }).set("Authorization", a.auth).expect(200);
    expect(catalogo.body.items).toEqual(expect.arrayContaining([expect.objectContaining({ key: proveedor, category: "luz" })]));
    const afiliacion = { billerKey: proveedor, supplyNumber: "123456" };
    await request(app).post("/api/bills/affiliate").set("Authorization", a.auth).send({ ...afiliacion, supplyNumber: "444444" }).expect(404);

    const altas = await Promise.all(Array.from({ length: 2 }, () =>
      request(app).post("/api/bills/affiliate").set("Authorization", a.auth).send(afiliacion)
    ));
    expect(altas.map((res) => res.status)).toEqual([200, 200]);
    expect(altas[1].body.id).toBe(altas[0].body.id);
    reciboId = altas[0].body.id;
    const ruta = `/api/bills/${reciboId}`;
    await request(app).post(`${ruta}/pay`).set("Authorization", b.auth).expect(404);
    await request(app).post(`${ruta}/suspend`).set("Authorization", a.auth).expect(200);
    await request(app).post(`${ruta}/pay`).set("Authorization", a.auth).expect(409);
    await request(app).post(`${ruta}/resume`).set("Authorization", a.auth).expect(200);
    const pagos = await Promise.all(Array.from({ length: 2 }, () =>
      request(app).post(`${ruta}/pay`).set("Authorization", a.auth)
    ));
    expect(pagos.map((pago) => [pago.status, pago.body.paid])).toEqual([[200, true], [200, true]]);
    expect(await prisma.transaction.count({ where: { accountId: a.cuenta, category: "SERVICIOS" } })).toBe(1);
    const cuenta = await prisma.account.findUniqueOrThrow({ where: { id: a.cuenta } });
    expect(Number(cuenta.availableBalance)).toBe(440);
  });

  it("persiste los parámetros y aplica límites, geocontrol y reservas con aislamiento", async () => {
    const limites = { limitOnline: 75, limitAtm: 30, geoPeru: true, geoIntl: false };
    await request(app).put("/api/security/limits").set("Authorization", a.auth).send({ ...limites, limitOnline: -1 }).expect(400);
    await request(app).put("/api/security/limits").set("Authorization", a.auth).send(limites).expect(200);
    const guardados = await request(app).get("/api/security/limits").set("Authorization", a.auth).expect(200);
    expect(guardados.body).toEqual(limites);
    const ajenos = await request(app).get("/api/security/limits").set("Authorization", b.auth).expect(200);
    expect(ajenos.body.limitOnline).toBe(1500);
    await request(app).post("/api/qr/pay").set("Authorization", a.auth).send({ merchant: "Prueba", amount: 20 }).expect(422);

    await request(app).put("/api/security/limits").set("Authorization", a.auth).send({ ...limites, geoPeru: false }).expect(200);
    await request(app).post("/api/qr/pay").set("Authorization", a.auth).send({ merchant: "Prueba", amount: 5 }).expect(403);
    await request(app).put("/api/security/limits").set("Authorization", a.auth).send(limites).expect(200);
    await request(app).post("/api/qr/pay").set("Authorization", a.auth).send({ merchant: "Prueba", amount: 10 }).expect(201);

    const reservas = await Promise.all(Array.from({ length: 2 }, () =>
      request(app).post("/api/withdrawals").set("Authorization", a.auth).send({ amount: 20 })
    ));
    expect(reservas.map((res) => res.status).sort()).toEqual([201, 422]);
    const retiro = reservas.find((res) => res.status === 201)!.body;
    await request(app).post(`/api/withdrawals/${retiro.id}/cancel`).set("Authorization", b.auth).expect(404);
    await request(app).post(`/api/withdrawals/${retiro.id}/cancel`).set("Authorization", a.auth).expect(204);
    const saldo = await request(app).get("/api/account").set("Authorization", a.auth).expect(200);
    expect(saldo.body).toMatchObject({ availableBalance: 430, heldBalance: 0 });
  });

  it("filtra, pagina y suma movimientos, y genera un PDF cifrado para el correo de la cuenta", async () => {
    const movimiento = { kind: "CREDIT", category: "INGRESOS", name: "Abono de prueba", amount: 100, meta: "", icon: "add", iconBg: "#fff", iconFg: "#000" } as const;
    await prisma.transaction.createMany({ data: [
      { ...movimiento, accountId: a.cuenta, createdAt: new Date(Date.now() - 20 * 86_400_000) },
      { ...movimiento, accountId: b.cuenta, kind: "DEBIT", category: "COMPRAS" },
    ] });
    const pagina = await request(app).get("/api/transactions?period=7d&limit=1").set("Authorization", a.auth).expect(200);
    expect(pagina.body.items).toHaveLength(1);
    expect(pagina.body.nextCursor).toBe(pagina.body.items[0].id);
    const segunda = await request(app).get(`/api/transactions?period=7d&limit=1&cursor=${pagina.body.nextCursor}`).set("Authorization", a.auth).expect(200);
    expect(segunda.body.items[0].id).not.toBe(pagina.body.items[0].id);
    expect(segunda.body.nextCursor).toBeNull();
    await request(app).get(`/api/transactions?period=7d&cursor=${pagina.body.nextCursor}`).set("Authorization", b.auth).expect(400);
    const gastos = await request(app).get("/api/transactions/spending?period=30d").set("Authorization", a.auth).expect(200);
    expect(gastos.body).toMatchObject({ total: 70, count: 2, items: [{ category: "servicios", amount: 60, count: 1 }, { category: "qr", amount: 10, count: 1 }] });

    const fechaLima = new Date(Date.now() - 5 * 3_600_000);
    const body = { month: fechaLima.getUTCMonth() + 1, year: fechaLima.getUTCFullYear(), password: "Clave-pdf-prueba-908!" };
    await request(app).post("/api/statements/send").set("Authorization", a.auth).send({ ...body, password: "1234" }).expect(400);
    await request(app).post("/api/statements/send").set("Authorization", a.auth).send(body).expect(204);
    const envio = correoSimulado.mock.lastCall!;
    expect(envio[0]).toBe(emailA);
    expect(envio[2]).not.toContain(body.password);
    const pdf = Buffer.from(envio[3]![0].content, "base64").toString("latin1");
    expect(pdf).toMatch(/^%PDF-1\.7/);
    expect(pdf).toContain("/AESV3");
    expect(pdf).not.toContain("Abono de prueba");
  });

  it("confirma correo, teléfono y contraseña con OTP de uso único", async () => {
    const otp = async (destino: string) => {
      await request(app).post("/api/profile/otp/request").set("Authorization", a.auth).expect(204);
      const ultimo = correoSimulado.mock.lastCall!;
      expect(ultimo[0]).toBe(destino);
      return [...ultimo[2].matchAll(/class="nb-digit"[^>]*>(\d)/g)].map((digito) => digito[1]).join("");
    };

    const codigoCorreo = await otp(emailA);
    await request(app).post("/api/profile/email").set("Authorization", a.auth).send({ newEmail: emailNuevo, otpCode: codigoCorreo }).expect(200);
    const codigoTelefono = await otp(emailNuevo);
    const intentos = await Promise.all(["912345671", "912345672"].map((newPhone) =>
      request(app).post("/api/profile/phone").set("Authorization", a.auth).send({ newPhone, otpCode: codigoTelefono })
    ));
    expect(intentos.map((res) => res.status).sort()).toEqual([200, 400]);

    await prisma.refreshToken.create({ data: { userId: a.id, tokenHash: sufijo, expiresAt: new Date(Date.now() + 60_000) } });
    const codigoClave = await otp(emailNuevo);
    const nuevaClave = "ClaveNuevaSegura1!";
    await request(app).post("/api/profile/password").set("Authorization", a.auth).send({
      currentPassword: clave, newPassword: nuevaClave, otpCode: codigoClave,
    }).expect(204);
    const nueva = await prisma.user.findUniqueOrThrow({ where: { id: a.id } });
    expect(nueva.passwordHash).toMatch(/^\$argon2id\$/);
    expect(await verificarContrasena(nuevaClave, nueva.passwordHash)).toBe(true);
    expect((await prisma.refreshToken.findUniqueOrThrow({ where: { tokenHash: sufijo } })).revokedAt).toBeInstanceOf(Date);
  });
  it("emite el OTP de transferencia al correo actual y conserva el comprobante de un único débito", async () => {
    const alta = await request(app).post("/api/payees").set("Authorization", a.auth)
      .send({ name: "Pago de prueba", bank: "Banco de prueba", accountNumber: "1200345678" }).expect(201);
    await request(app).post("/api/transfers/otp/request").set("Authorization", a.auth).expect(204);
    const ultimo = correoSimulado.mock.lastCall!;
    expect(ultimo[0]).toBe(emailNuevo);
    const otpCode = [...ultimo[2].matchAll(/class="nb-digit"[^>]*>(\d)/g)].map((digito) => digito[1]).join("");
    const entrada = { payeeId: alta.body.id, amount: 5, concept: "Prueba de transferencia", otpCode };
    const respuestas = await Promise.all(Array.from({ length: 2 }, () =>
      request(app).post("/api/transfers").set("Authorization", a.auth).send(entrada)
    ));
    expect(respuestas.map(({ status }) => status).sort()).toEqual([201, 400]);
    const comprobante = respuestas.find(({ status }) => status === 201)!.body;
    expect(comprobante.reference).toBe(`NV-${comprobante.transactionId.toUpperCase()}`);
    expect(await prisma.transaction.count({ where: { accountId: a.cuenta, category: "TRANSFERENCIAS", amount: 5 } })).toBe(1);
  });

});
