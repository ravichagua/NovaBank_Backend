const billFindFirst = jest.fn();
const accountFindUnique = jest.fn();
const userFindUniqueOrThrow = jest.fn();
const transactionMock = jest.fn();
const registrarTransaccion = jest.fn();
const registrarAuditoria = jest.fn();

jest.mock("../../libreria/prisma", () => ({
  prisma: {
    bill: { findFirst: billFindFirst },
    account: { findUnique: accountFindUnique },
    user: { findUniqueOrThrow: userFindUniqueOrThrow },
    $transaction: transactionMock,
  },
}));
jest.mock("../transacciones/transacciones.servicio", () => ({ registrarTransaccion }));
jest.mock("../auditoria/auditoria.servicio", () => ({ registrarAuditoria }));

import { pagarRecibo } from "./recibos.servicio";

const bill = { id: "bill-1", userId: "user-1", suspended: false, paid: false, amount: 50, name: "Luz del Sur", billerKey: "luz-del-sur", icon: "bolt" };
const transactionClient = {
  account: { update: jest.fn() },
  bill: { update: jest.fn() },
};

describe("servicio de recibos", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    billFindFirst.mockResolvedValue(bill);
    accountFindUnique.mockResolvedValue({ id: "account-1", availableBalance: 500 });
    userFindUniqueOrThrow.mockResolvedValue({ alertPurchase: true });
    transactionMock.mockImplementation((operation: (tx: typeof transactionClient) => Promise<unknown>) => operation(transactionClient));
    registrarTransaccion.mockResolvedValue({ id: "transaction-1" });
  });

  it("debita el saldo y registra la transacción dentro de una transacción de base de datos", async () => {
    await pagarRecibo("user-1", "bill-1");

    expect(billFindFirst).toHaveBeenCalledWith({ where: { id: "bill-1", userId: "user-1" } });
    expect(transactionMock).toHaveBeenCalledTimes(1);
    expect(transactionClient.account.update).toHaveBeenCalledWith({ where: { userId: "user-1" }, data: { availableBalance: { decrement: 50 } } });
    expect(transactionClient.bill.update).toHaveBeenCalledWith({ where: { id: "bill-1" }, data: { paid: true, paidAt: expect.any(Date) } });
    expect(registrarTransaccion).toHaveBeenCalledWith(
      transactionClient,
      "user-1",
      "account-1",
      expect.objectContaining({ category: "SERVICIOS", amount: 50 }),
      expect.objectContaining({ title: "Servicio pagado" })
    );
  });

  it("rechaza el pago sin saldo y no inicia la transacción", async () => {
    accountFindUnique.mockResolvedValue({ id: "account-1", availableBalance: 20 });

    await expect(pagarRecibo("user-1", "bill-1")).rejects.toMatchObject({ status: 400, message: "Saldo insuficiente" });

    expect(transactionMock).not.toHaveBeenCalled();
    expect(registrarTransaccion).not.toHaveBeenCalled();
    expect(registrarAuditoria).toHaveBeenCalledWith(expect.objectContaining({ action: "bill_payment_failed_insufficient_balance", success: false }));
  });
});