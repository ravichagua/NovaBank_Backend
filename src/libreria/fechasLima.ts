const hora = 60 * 60 * 1000;

export function inicioMesLima(anio: number, mes: number) {
  return new Date(Date.UTC(anio, mes - 1, 1, 5));
}

export function inicioDiasLima(dias: number, ahora = new Date()) {
  const horaLocal = new Date(ahora.getTime() - 5 * hora);
  return new Date(Date.UTC(horaLocal.getUTCFullYear(), horaLocal.getUTCMonth(), horaLocal.getUTCDate() - dias + 1, 5));
}
