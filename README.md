# NovaBank API

API de demostración para la aplicación móvil de NovaBank. Usa Express 4, TypeScript 5.9, Prisma 7.10 y PostgreSQL. La configuración fija las dependencias efectivas en `package-lock.json`. Prisma genera el cliente en `src/generado/prisma` durante la instalación y la compilación. La API se conecta con el adaptador PostgreSQL de Prisma. Requiere Node.js 24.11 o posterior. La CI usa Node.js 24 y PostgreSQL 16.

## Desarrollo local

Crea una base PostgreSQL de desarrollo y una base separada para pruebas. Configura las variables de `.env` con los nombres y ejemplos de `.env.example`.

```bash
cp .env.example .env
npm ci
npm run prisma:migrate
npm run prisma:seed
npm run dev
```

`npm run prisma:seed` agrega proveedores ficticios para desarrollo, con suministro `10000001`. El catálogo de cable tiene un suministro al día. Los importes se debitan del saldo de demostración. El retiro sin tarjeta reserva saldo y lo libera al cancelar o vencer. Para cobrar a proveedores o liquidar retiros reales se necesita la integración con sus redes.

La API escucha en `http://localhost:3000`. `GET /health` indica que está activa y `GET /health/db` comprueba la conexión a PostgreSQL.

## Flujos de Proyecto Scrum

Todos estos endpoints requieren `Authorization: Bearer <accessToken>`.

| Incidencias | Contrato |
|---|---|
| #7–#9 | `POST /api/profile/otp/request` emite el código. `POST /api/profile/email`, `/phone` y `/password` aceptan el nuevo dato y `otpCode`. Un cambio de contraseña requiere también `currentPassword` y revoca las sesiones de renovación. |
| #10 | `GET /api/payees` lista los contactos. `POST /api/payees` crea. `PUT /api/payees/:id` edita. `DELETE /api/payees/:id` elimina. El cuerpo de alta o edición incluye `name`, `bank` y `accountNumber`. |
| #16–#19 | `GET /api/bills/catalog?q=texto` busca proveedores activos. `POST /api/bills/affiliate` recibe `billerKey` y `supplyNumber` y devuelve el recibo afiliado. `GET /api/bills` lista los recibos. `POST /api/bills/:id/pay`, `/suspend` y `/resume` cobran, suspenden y reactivan. Un reintento de pago del mismo recibo devuelve su estado vigente. |
| #20–#25 | `GET /api/security/limits` consulta los valores y `PUT` guarda `limitOnline`, `limitAtm`, `geoPeru` y `geoIntl`. Los topes en soles se evalúan en una ventana de 24 horas. Pagos QR, servicios y transferencias comparten el tope en línea. `POST /api/withdrawals` reserva saldo de cajero con el campo `amount`. El país se aproxima a partir de la IP verificada por el servidor. |
| #26–#27 | `GET /api/transactions?period=7d\|30d\|90d\|all&limit=50&cursor=ID` devuelve `items` y `nextCursor`. Sin período ni cursor se conserva el listado anterior. `GET /api/transactions/spending?period=30d` devuelve monto y cantidad por categoría de débito, además del total. Los períodos usan el calendario de Lima. |
| #28 | `POST /api/statements/send` recibe `month`, `year` y `password` de 12–64 caracteres ASCII sin espacios. Envía un PDF AES-256 al correo registrado y devuelve 204 cuando el proveedor acepta el envío. |

El código de confirmación es de un solo uso. El despliegue necesita Brevo o Resend para entregar OTP y estados de cuenta. Configura las credenciales en el servidor. Para geocontrol tras un proxy configura `TRUST_PROXY_HOPS` con el número comprobado de saltos de confianza. El valor inicial es cero. En producción las operaciones protegidas requieren un país reconocido.

## Verificación

```bash
npm run typecheck
npm run test:ci
npm run build
npm audit
```

Para incluir la integración HTTP y la base real, apunta `DATABASE_URL` a la base temporal de pruebas, aplica `npm run prisma:migrate` y ejecuta `RUN_NOVABANK_DATABASE_TESTS=1 npm run test:ci`. Las pruebas crean y limpian cuentas aisladas y simulan la entrega externa de correo. El workflow `API - pruebas` ejecuta estas verificaciones automáticamente.

Para ejecutar la versión compilada localmente usa `npm start`. El repositorio incluye un Blueprint `render.yaml` con el proceso de compilación y migración para Render. Los controles del workflow de despliegue usan `API_BASE_URL` para consultar los endpoints de salud.
