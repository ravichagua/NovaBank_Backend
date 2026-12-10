import request from "supertest";
import { crearApp } from "../../aplicacion";

describe("Health API", () => {
  const app = crearApp();

  it("responde correctamente en GET /health", async () => {
    const respuesta = await request(app).get("/health");

    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toEqual({ status: "ok" });
  });

  it("responde 404 para una ruta inexistente", async () => {
    const respuesta = await request(app).get("/ruta-inexistente");

    expect(respuesta.status).toBe(404);
    expect(respuesta.body).toEqual({ error: "Recurso no encontrado" });
  });

  it.each([
    ["GET", "/api/notifications"],
    ["GET", "/api/security/alerts"],
    ["POST", "/api/statements/send"],
    ["GET", "/api/bills"],
    ["POST", "/api/audit/events"],
    ["GET", "/api/admin/stats"],
  ])("exige autenticación en %s %s", async (metodo, ruta) => {
    const respuesta = await request(app)[metodo.toLowerCase() as "get" | "post"](ruta);

    expect(respuesta.status).toBe(401);
    expect(respuesta.body).toEqual({ error: "No autenticado" });
  });
});
