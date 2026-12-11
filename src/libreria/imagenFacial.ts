import sharp from "sharp";
import { ErrorHttp } from "../intermediarios/manejadorErrores";

const MAX_BASE64 = 5 * 1024 * 1024;

export async function normalizarImagenFacial(entrada: string): Promise<string> {
  const base64 = entrada.replace(/^data:image\/(?:jpeg|png|webp);base64,/i, "");
  if (base64.length > MAX_BASE64 || base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    throw new ErrorHttp(422, "Envía una imagen JPEG, PNG o WebP válida y menor de 4 MB");
  }
  try {
    const imagen = sharp(Buffer.from(base64, "base64"), { limitInputPixels: 24_000_000 });
    const { format, pages } = await imagen.metadata();
    if (!format || !["jpeg", "png", "webp"].includes(format) || (pages ?? 1) !== 1) {
      throw new Error("Formato de imagen no admitido");
    }
    return (await imagen.rotate()
      .resize({ width: 1024, height: 1024, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 80 })
      .toBuffer()).toString("base64");
  } catch {
    throw new ErrorHttp(422, "La imagen no es válida o supera la resolución permitida");
  }
}
