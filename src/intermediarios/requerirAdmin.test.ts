const userFindUnique = jest.fn();

jest.mock("../libreria/prisma", () => ({ prisma: { user: { findUnique: userFindUnique } } }));

import type { NextFunction, Response } from "express";
import type { SolicitudAutenticada } from "./requerirAutenticacion";
import { requerirAdmin } from "./requerirAdmin";

function responseMock(): Response {
  return { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() } as unknown as Response;
}

describe("middleware de autorización administrativa", () => {
  beforeEach(() => jest.clearAllMocks());

  it("permite un rol ADMIN activo consultado en la base de datos", async () => {
    userFindUnique.mockResolvedValue({ role: "ADMIN", isActive: true, deletedAt: null });
    const siguiente = jest.fn() as NextFunction;

    await requerirAdmin({ user: { id: "admin-1", email: "admin@example.com" } } as SolicitudAutenticada, responseMock(), siguiente);

    expect(siguiente).toHaveBeenCalled();
  });

  it.each([
    ["CLIENTE", true, null],
    ["ADMIN", false, null],
    ["ADMIN", true, new Date()],
  ])("rechaza rol no autorizado, inactivo o dado de baja", async (role, isActive, deletedAt) => {
    userFindUnique.mockResolvedValue({ role, isActive, deletedAt });
    const response = responseMock();
    const siguiente = jest.fn() as NextFunction;

    await requerirAdmin({ user: { id: "user-1", email: "user@example.com" } } as SolicitudAutenticada, response, siguiente);

    expect(response.status).toHaveBeenCalledWith(403);
    expect(siguiente).not.toHaveBeenCalled();
  });
});