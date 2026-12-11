import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';

const baseUrl = (__ENV.BASE_URL || '').replace(/\/+$/, '');
const respuestas429 = new Counter('respuestas_429');
const solo200 = http.expectedStatuses(200);

function leerJson(respuesta) {
  try {
    return respuesta.json();
  } catch {
    return null;
  }
}

function consultar(ruta) {
  return http.get(`${baseUrl}${ruta}`, {
    timeout: '5s',
    redirects: 0,
    responseCallback: solo200,
  });
}

function saldoValido(respuesta) {
  return respuesta.status === 200 &&
    Number.isFinite(leerJson(respuesta)?.availableBalance);
}

function movimientosValidos(respuesta) {
  return respuesta.status === 200 && Array.isArray(leerJson(respuesta)?.items);
}

const rutaSaldo = '/api/account';
const rutaMovimientos = '/api/transactions?limit=50';

export function setup() {
  if (!baseUrl) throw new Error('Configura BASE_URL con la URL del backend de pruebas.');

  const cuenta = consultar(rutaSaldo);
  const historial = consultar(rutaMovimientos);
  if (!saldoValido(cuenta) || !movimientosValidos(historial)) {
    throw new Error(
      `Falló la verificación previa (saldo HTTP ${cuenta.status}, movimientos HTTP ${historial.status}).`,
    );
  }
}

export function saldo() {
  const respuesta = consultar(rutaSaldo);
  respuestas429.add(Number(respuesta.status === 429));
  check(respuesta, { 'saldo HTTP 200 y balance numérico': saldoValido });
}

export function movimientos() {
  const respuesta = consultar(rutaMovimientos);
  respuestas429.add(Number(respuesta.status === 429));
  check(respuesta, { 'movimientos HTTP 200 y lista de items': movimientosValidos });
}
