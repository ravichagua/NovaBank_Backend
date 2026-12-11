import { Express } from "express";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import morgan from "morgan";
import { env } from "../configuracion/entorno";

const formatoProduccion = ":method :ruta-segura :status :response-time ms";
morgan.token("ruta-segura", (req) => {
  const ruta = req.url?.split("?")[0];
  return ruta && /^\/api\/dni\//i.test(ruta) ? "/api/dni/:dni" : ruta;
});

export function applySecurityMiddleware(app: Express): void {
  app.disable("x-powered-by");
  app.set("trust proxy", env.TRUST_PROXY_HOPS);

  app.use(helmet());
  app.use(compression());
  app.use(
    cors({
      origin: env.corsOrigins.length > 0 ? env.corsOrigins : !env.isProduction,
    })
  );
  app.use(morgan(env.isProduction ? formatoProduccion : "dev"));
  app.use("/api", (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
}
