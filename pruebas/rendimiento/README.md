# SLA propuesto para el backend de NovaBank

Las metas aplican a consultas autenticadas con Render y Neon activos. La carga de referencia es de **5 solicitudes por segundo durante 10 minutos**, con 3 consultas de saldo y 2 de movimientos por segundo desde un solo generador. El historial pide hasta 50 movimientos. Usa una cuenta ficticia con al menos 50 movimientos para que el tamaño de la respuesta sea comparable entre corridas.

| Indicador | Criterio de aceptación por corrida |
|---|---|
| Latencia de saldo, `GET /api/account` | p95 ≤ 800 ms entre respuestas HTTP 200 |
| Latencia de movimientos, `GET /api/transactions?limit=50` | p95 ≤ 1 200 ms entre respuestas HTTP 200 |
| Consultas correctas de saldo | Más del 99 % devuelve HTTP 200 y un saldo numérico |
| Consultas correctas de movimientos | Más del 99 % devuelve HTTP 200 y una lista de movimientos |
| Respuestas limitadas durante la carga | Cero respuestas HTTP 429 |
| Carga generada | Cero iteraciones omitidas por k6. Se programan 1 800 consultas de saldo y 1 200 de movimientos |

El p95 mide el tiempo HTTP de envío, espera y recepción. Los timeouts de las consultas se fijan en 5 s y cuentan como consultas fallidas. Una respuesta HTTP 200 con formato inesperado también cuenta como fallo de su ruta. Las verificaciones previas y el login, si se usa, quedan fuera de los umbrales por ruta.

Como criterio de aceptación del despliegue, ejecuta tres corridas consecutivas y exige que las tres cumplan todos los umbrales. Estas metas son propuestas para la tarea. La disponibilidad mensual requiere una medición continua con su propia ventana.

## Ejecutar

Usa un servicio de pruebas de Render con esta rama, una base de datos de prueba y `PERFORMANCE_TEST_MODE=true`. Cada corrida programa 3 000 consultas, por encima del límite global de 300 por IP cada 15 minutos del despliegue habitual.

### Sin token

Configura en el servicio de pruebas `PERFORMANCE_TEST_USER_ID` con el UUID de una cuenta ficticia y `PERFORMANCE_TEST_KEY` con una clave aleatoria de al menos 32 caracteres. Puedes generarla con `openssl rand -hex 32`. La cuenta debe contener exclusivamente datos ficticios, incluidos los datos de tarjeta que devuelve la consulta de saldo. El script envía la clave en el encabezado `X-Performance-Test-Key` para consultar saldo y movimientos sin JWT.

```bash
export BASE_URL='https://TU-SERVICIO-DE-PRUEBAS.onrender.com'
printf 'Clave del servicio de pruebas: '
IFS= read -rs PERFORMANCE_TEST_KEY
printf '\n'
export PERFORMANCE_TEST_KEY
K6_SIN_TOKEN=true k6 run --config pruebas/rendimiento/sla.json --summary-export resultado-sla.json pruebas/rendimiento/backend.js
unset PERFORMANCE_TEST_KEY
```

Identifica las corridas sin token en el informe. Sus resultados corresponden a la consulta de datos y excluyen la validación del JWT.

### Con token

Desde la raíz del backend, en Bash o Zsh, configura `BASE_URL` con la URL del servicio y `TEST_EMAIL` con el correo de la cuenta ficticia. El siguiente comando pide la contraseña sin mostrarla:

```bash
export BASE_URL='https://TU-SERVICIO-DE-PRUEBAS.onrender.com'
export TEST_EMAIL='tu-cuenta-de-prueba@example.com'
printf 'Contraseña de la cuenta de prueba: '
IFS= read -rs TEST_PASSWORD
printf '\n'
export TEST_PASSWORD
k6 run --config pruebas/rendimiento/sla.json --summary-export resultado-sla.json pruebas/rendimiento/backend.js
unset TEST_PASSWORD
```

Si ya tienes un token vigente para toda la corrida, exporta `ACCESS_TOKEN` y ejecuta solo la línea de k6. En cada corrida, k6 devuelve un código distinto de cero si falla algún umbral. Usa un nombre distinto para cada archivo de resultados y registra la versión desplegada, la región y la hora de inicio.
