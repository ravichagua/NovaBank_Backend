CREATE TABLE "suministros_demo" (
    "proveedor" TEXT NOT NULL,
    "numero_suministro" TEXT NOT NULL,
    "monto" DECIMAL(12,2) NOT NULL CHECK ("monto" >= 0),
    "fecha_vencimiento" TIMESTAMP(3) NOT NULL,
    "consumo" TEXT,
    CONSTRAINT "suministros_demo_pkey" PRIMARY KEY ("proveedor", "numero_suministro"),
    CONSTRAINT "suministros_demo_proveedor_fkey" FOREIGN KEY ("proveedor")
        REFERENCES "proveedores_servicio"("clave") ON DELETE CASCADE ON UPDATE CASCADE
);
