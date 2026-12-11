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

function consultar(ruta, token) {
  const headers = token
    ? { Authorization: `Bearer ${token}` }
    : { 'X-Performance-Test-Key': __ENV.PERFORMANCE_TEST_KEY };
  return http.get(`${baseUrl}${ruta}`, {
    headers,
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

  const sinToken = __ENV.K6_SIN_TOKEN === 'true';
  if (sinToken && !__ENV.PERFORMANCE_TEST_KEY) {
    throw new Error('Configura PERFORMANCE_TEST_KEY con la clave del servicio de pruebas.');
  }
  let token = sinToken ? null : __ENV.ACCESS_TOKEN;
  if (!sinToken && !token) {
    if (!__ENV.TEST_EMAIL || !__ENV.TEST_PASSWORD) {
      throw new Error('Configura ACCESS_TOKEN o TEST_EMAIL y TEST_PASSWORD.');
    }

    const login = http.post(
      `${baseUrl}/api/auth/login`,
      JSON.stringify({ email: __ENV.TEST_EMAIL, password: __ENV.TEST_PASSWORD }),
      {
        headers: { 'Content-Type': 'application/json' },
        timeout: '60s',
        redirects: 0,
      },
    );
    token = leerJson(login)?.accessToken;
    if (login.status !== 200 || typeof token !== 'string' || !token) {
      throw new Error(`Falló el login de la cuenta de prueba (HTTP ${login.status}).`);
    }
  }

  const cuenta = consultar(rutaSaldo, token);
  const historial = consultar(rutaMovimientos, token);
  if (!saldoValido(cuenta) || !movimientosValidos(historial)) {
    throw new Error(
      `Falló la verificación previa (saldo HTTP ${cuenta.status}, movimientos HTTP ${historial.status}).`,
    );
  }

  return { token };
}

export function saldo({ token }) {
  const respuesta = consultar(rutaSaldo, token);
  respuestas429.add(Number(respuesta.status === 429));
  check(respuesta, { 'saldo HTTP 200 y balance numérico': saldoValido });
}

export function movimientos({ token }) {
  const respuesta = consultar(rutaMovimientos, token);
  respuestas429.add(Number(respuesta.status === 429));
  check(respuesta, { 'movimientos HTTP 200 y lista de items': movimientosValidos });
}
