import { describe, expect, it } from 'vitest';
import { esFechaValida, fechaChile, finDiaChile, inicioDiaChile } from '../../../server/lib/fechas';

describe('fechas en hora de Chile', () => {
  it('de noche sigue siendo el mismo día aunque en UTC ya sea el siguiente', () => {
    expect(fechaChile(new Date('2026-12-24T02:30:00Z'))).toBe('2026-12-23');
    expect(fechaChile(new Date('2026-06-24T03:30:00Z'))).toBe('2026-06-23');
  });

  it('calcula el inicio y el fin del día en verano y en invierno', () => {
    expect(inicioDiaChile('2026-12-23')).toBe('2026-12-23T03:00:00.000Z');
    expect(finDiaChile('2026-12-23')).toBe('2026-12-24T03:00:00.000Z');
    expect(inicioDiaChile('2026-06-23')).toBe('2026-06-23T04:00:00.000Z');
  });

  it('respeta los días de cambio de hora', () => {
    // 5 de abril de 2026: vuelve al horario de invierno. 6 de septiembre: al de verano.
    expect(inicioDiaChile('2026-04-05')).toBe('2026-04-05T04:00:00.000Z');
    expect(inicioDiaChile('2026-09-06')).toBe('2026-09-06T04:00:00.000Z');
    expect(finDiaChile('2026-09-06')).toBe('2026-09-07T03:00:00.000Z');
  });

  it('pasa bien de mes y de año', () => {
    expect(finDiaChile('2026-12-31')).toBe('2027-01-01T03:00:00.000Z');
  });

  it.each(['2026-02-31', '23-12-2026', '', null])('rechaza la fecha %s', (fecha) => {
    expect(esFechaValida(fecha)).toBe(false);
  });
});
