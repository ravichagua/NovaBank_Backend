import { v2 as cloudinary } from "cloudinary";
import { env } from "../configuracion/entorno";
import { ErrorHttp } from "../intermediarios/manejadorErrores";
import { normalizarImagenFacial } from "./imagenFacial";

const PREFIJO_REFERENCIA = "cloudinary-auth:";

if (env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET) {
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
    secure: true,
  });
}

export async function subirReferenciaFacial(base64: string, idPublico: string): Promise<string> {
  if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) {
    throw new ErrorHttp(503, "El almacenamiento de fotos no está configurado");
  }

  const imagen = await normalizarImagenFacial(base64);
  const resultado = await cloudinary.uploader.upload(`data:image/jpeg;base64,${imagen}`, {
    folder: "novabank/face-references",
    public_id: idPublico,
    overwrite: true,
    resource_type: "image",
    type: "authenticated",
    format: "jpg",
  });

  return PREFIJO_REFERENCIA + resultado.public_id;
}

export function urlTemporalReferenciaFacial(referencia: string): string {
  if (!referencia.startsWith(PREFIJO_REFERENCIA)) return referencia;
  if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) {
    throw new ErrorHttp(503, "El almacenamiento de fotos no está configurado");
  }
  return cloudinary.utils.private_download_url(referencia.slice(PREFIJO_REFERENCIA.length), "jpg", {
    type: "authenticated",
    resource_type: "image",
    expires_at: Math.floor(Date.now() / 1000) + 120,
  });
}
