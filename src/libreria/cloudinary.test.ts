import sharp from "sharp";

const publicId = "novabank/face-references/usuario-1";
const upload = jest.fn().mockResolvedValue({ public_id: publicId });
const privateDownloadUrl = jest.fn().mockReturnValue("https://cdn.example.test/temporal");

jest.mock("cloudinary", () => ({
  v2: {
    config: jest.fn(),
    uploader: { upload },
    utils: { private_download_url: privateDownloadUrl },
  },
}));

jest.mock("../configuracion/entorno", () => ({
  env: {
    CLOUDINARY_CLOUD_NAME: "test-cloud",
    CLOUDINARY_API_KEY: "test-key",
    CLOUDINARY_API_SECRET: "test-secret",
  },
}));

import { subirReferenciaFacial, urlTemporalReferenciaFacial } from "./cloudinary";

describe("almacenamiento de referencias faciales", () => {
  it("normaliza la imagen y guarda una referencia a un recurso autenticado", async () => {
    const imagen = await sharp({ create: { width: 5, height: 5, channels: 3, background: "white" } }).png().toBuffer();
    await expect(subirReferenciaFacial(`data:image/png;base64,${imagen.toString("base64")}`, "usuario-1"))
      .resolves.toBe(`cloudinary-auth:${publicId}`);

    expect(upload).toHaveBeenCalledWith(
      expect.stringMatching(/^data:image\/jpeg;base64,/),
      expect.objectContaining({
        folder: "novabank/face-references",
        public_id: "usuario-1",
        overwrite: true,
        resource_type: "image",
        type: "authenticated",
      })
    );
  });

  it("rechaza imágenes inválidas antes de llamar al proveedor", async () => {
    upload.mockClear();
    const texto = Buffer.from("No es una imagen").toString("base64");
    await expect(subirReferenciaFacial(texto, "usuario-1")).rejects.toMatchObject({ status: 422 });
    expect(upload).not.toHaveBeenCalled();
  });

  it("crea un acceso firmado de corta duración para la comparación en el servidor", () => {
    expect(urlTemporalReferenciaFacial(`cloudinary-auth:${publicId}`)).toBe("https://cdn.example.test/temporal");
    expect(privateDownloadUrl).toHaveBeenCalledWith(publicId, "jpg", expect.objectContaining({
      type: "authenticated",
      expires_at: expect.any(Number),
    }));
  });

  it("mantiene disponibles las referencias anteriores mientras se migran", () => {
    expect(urlTemporalReferenciaFacial("https://cdn.example.test/anterior")).toBe("https://cdn.example.test/anterior");
  });
});
