import { Router } from "express";
import { autenticarLecturaDeRendimiento } from "../../intermediarios/requerirAutenticacion";
import { asyncHandler } from "../../libreria/manejadorAsincrono";
import { manejadorListarTransacciones } from "./transacciones.controlador";

export const transactionsRouter = Router();

transactionsRouter.get("/", autenticarLecturaDeRendimiento, asyncHandler(manejadorListarTransacciones));
