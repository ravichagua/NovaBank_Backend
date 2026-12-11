# SLA propuesto para el backend de NovaBank

Las metas aplican a consultas de lectura de una cuenta ficticia con Render y Neon activos. La carga de referencia es de **5 solicitudes por segundo durante 10 minutos**, con 3 consultas de saldo y 2 de movimientos por segundo desde un solo generador. El historial pide hasta 50 movimientos. Usa una cuenta ficticia con al menos 50 movimientos para que el tamaño de la respuesta sea comparable entre corridas.

| Indicador | Criterio de aceptación por corrida |
|---|---|
| Latencia de saldo, `GET /api/account` | p95 ≤ 800 ms entre respuestas HTTP 200 |
| Latencia de movimientos, `GET /api/transactions?limit=50` | p95 ≤ 1 200 ms entre respuestas HTTP 200 |
| Consultas correctas de saldo | Más del 99 % devuelve HTTP 200 y un saldo numérico |
| Consultas correctas de movimientos | Más del 99 % devuelve HTTP 200 y una lista de movimientos |
| Respuestas limitadas durante la carga | Cero respuestas HTTP 429 |
| Carga generada | Cero iteraciones omitidas por k6. Se programan 1 800 consultas de saldo y 1 200 de movimientos |

El p95 mide el tiempo HTTP de envío, espera y recepción. Los timeouts de las consultas se fijan en 5 s y cuentan como consultas fallidas. Una respuesta HTTP 200 con formato inesperado también cuenta como fallo de su ruta. Las verificaciones previas quedan fuera de los umbrales por ruta.

Como criterio de aceptación del despliegue, ejecuta tres corridas consecutivas y exige que las tres cumplan todos los umbrales. Estas metas son propuestas para la tarea. La disponibilidad mensual requiere una medición continua con su propia ventana.

## Ejecutar

Usa un servicio de pruebas de Render con esta rama, una base de datos de prueba y `PERFORMANCE_TEST_MODE=true`. Cada corrida programa 3 000 consultas, por encima del límite global de 300 por IP cada 15 minutos del despliegue habitual.

Configura también `PERFORMANCE_TEST_USER_ID` con el UUID de un usuario ficticio con cuenta en la base de pruebas. Estas dos lecturas quedan accesibles sin credenciales en ese entorno. La consulta de saldo devuelve solo `availableBalance` y la de movimientos devuelve el historial de ese usuario fijo. Registra en el informe que el p95 de saldo corresponde a la consulta del importe, sin descifrado de tarjeta.

Desde la raíz del backend:

```bash
BASE_URL='https://TU-SERVICIO-DE-PRUEBAS.onrender.com' \
k6 run --config pruebas/rendimiento/sla.json --summary-export resultado-sla.json pruebas/rendimiento/backend.js
```

k6 devuelve un código distinto de cero si falla algún umbral. Usa un nombre distinto para cada archivo de resultados y registra la versión desplegada, la región y la hora de inicio.
