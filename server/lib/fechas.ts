// Fechas en la zona horaria de la ferretería. El servidor puede correr en UTC,
// donde de noche ya es el día siguiente.
const formatoFecha = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Santiago',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const HORA_MS = 60 * 60 * 1000;

// Día (YYYY-MM-DD) que marca el calendario en Chile.
export function fechaChile(date: Date = new Date()): string {
  return formatoFecha.format(date);
}

export function esFechaValida(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const fecha = new Date(`${value}T00:00:00Z`);
  // Comparar de vuelta descarta días inexistentes, como el 31 de febrero.
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === value;
}

// Instante (UTC ISO) en que empieza un día en Chile. Chile está a UTC-3 o UTC-4
// según la época: se toma la primera de esas horas que ya cae en ese día.
export function inicioDiaChile(fecha: string): string {
  const medianocheUtc = new Date(`${fecha}T00:00:00Z`).getTime();
  const conTres = new Date(medianocheUtc + 3 * HORA_MS);
  const inicio = fechaChile(conTres) === fecha ? conTres : new Date(medianocheUtc + 4 * HORA_MS);
  return inicio.toISOString();
}

// Suma (o resta) días del calendario. No usa bloques de 24 horas, porque los
// días de cambio de hora duran 23 o 25.
export function sumarDias(fecha: string, dias: number): string {
  const resultado = new Date(`${fecha}T00:00:00Z`);
  resultado.setUTCDate(resultado.getUTCDate() + dias);
  return resultado.toISOString().slice(0, 10);
}

// Etiqueta corta del día (Lun, Mar, …) capitalizada y sin punto.
export function etiquetaDia(fecha: string): string {
  const corta = new Intl.DateTimeFormat('es-CL', { timeZone: 'UTC', weekday: 'short' })
    .format(new Date(`${fecha}T00:00:00Z`))
    .replace('.', '');
  return corta.charAt(0).toUpperCase() + corta.slice(1);
}

// Instante en que termina el día, es decir, en que empieza el siguiente.
export function finDiaChile(fecha: string): string {
  return inicioDiaChile(sumarDias(fecha, 1));
}
