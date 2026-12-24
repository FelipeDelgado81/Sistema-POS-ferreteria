// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { base } from './pgFalso';
import { COOKIE, reiniciar } from './sesionPrueba';
import { createApp } from '../../../server/app';

vi.mock('pg', () => import('./pgFalso'));

const app = createApp();
const NO_EXISTE = '00000000-0000-0000-0000-000000000000';
const llamar = (metodo: 'get' | 'post' | 'put' | 'delete', ruta: string, body?: object) => {
  const req = request(app)[metodo](`/api${ruta}`).set('Cookie', COOKIE);
  return body ? req.send(body) : req;
};

const eva = { razonSocial: 'Eva', rut: '1-9', direccion: 'Calle 1', email: 'eva@prueba.cl', telefono: '9' };
const crear = async (cambios = {}) =>
  (await llamar('post', '/clientes', { ...eva, tipo: 'persona', ...cambios })).body;
const fiar = (clienteId: string, saldo: number, estado = 'pendiente') =>
  base.insertar(
    `with v as (insert into ventas (cliente_id, total, medio_pago) values ($1, $2, 'fiado') returning id)
     insert into fiados (venta_id, cliente_id, saldo_pendiente, estado) select id, $1, $2, $3 from v returning id`,
    [clienteId, saldo, estado],
  );

beforeEach(async () => {
  await reiniciar();
  await base.db.exec('truncate clientes, ventas, caja_diaria cascade');
});

afterAll(() => base.db.close());

describe('/api/clientes', () => {
  it('crea un cliente y lo devuelve sin deuda', async () => {
    const res = await llamar('post', '/clientes', { ...eva, tipo: 'Empresa' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      ...eva, id: expect.any(String), tipo: 'Empresa', deuda: 0, createdAt: expect.any(String),
    });
    expect((await llamar('get', `/clientes/${res.body.id}`)).body).toEqual(res.body);
  });

  it('la deuda suma solo los fiados pendientes', async () => {
    const { id } = await crear();
    await fiar(id, 1000);
    await fiar(id, 500);
    await fiar(id, 0, 'pagado');
    expect((await llamar('get', '/clientes')).body).toMatchObject([{ id, deuda: 1500 }]);
  });

  it('entrega todos los clientes aunque pasen de 1.000, por orden alfabético', async () => {
    await base.db.exec("insert into clientes (razon_social) select 'Cliente ' || i from generate_series(1, 1500) i");
    await crear({ razonSocial: 'Ana' });
    const { body } = await llamar('get', '/clientes');
    expect(body).toHaveLength(1501);
    expect(body[0].razonSocial).toBe('Ana');
  });

  it('dos clientes pueden no tener RUT, pero no repetirlo', async () => {
    await crear({ rut: '' });
    expect((await crear({ rut: ' ' })).rut).toBe('');
    await crear();
    const res = await llamar('post', '/clientes', { ...eva, tipo: 'persona' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Ya existe un cliente con ese RUT');
  });

  it('edita y borra un cliente', async () => {
    const { id } = await crear();
    const res = await llamar('put', `/clientes/${id}`, { ...eva, telefono: '', tipo: 'empresa' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id, telefono: '', tipo: 'Empresa' });
    expect((await llamar('delete', `/clientes/${id}`)).body).toEqual({ success: true });
    expect(await base.contar('clientes')).toBe(0);
  });

  it.each([
    [{ razonSocial: ' ' }, 'La razón social es obligatoria'],
    [{ tipo: 'otro' }, 'El tipo debe ser persona o empresa'],
    [{ razonSocial: 'x'.repeat(201) }, 'El texto es muy largo: el máximo es de 200 letras'],
    [{ direccion: 'x'.repeat(201) }, 'El texto es muy largo: el máximo es de 200 letras'],
  ])('rechaza %j', async (cambios, mensaje) => {
    const res = await llamar('post', '/clientes', { ...eva, tipo: 'persona', ...cambios });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(mensaje);
  });

  it.each(['get', 'put', 'delete'] as const)('%s de uno que no existe da 404', async (metodo) => {
    const res = await llamar(metodo, `/clientes/${NO_EXISTE}`, metodo === 'put' ? eva : undefined);
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Cliente no encontrado');
  });
});

describe('/api/fiados', () => {
  it('filtra por cliente y estado', async () => {
    const { id } = await crear();
    const otro = await crear({ rut: '2-7' });
    const fiadoId = await fiar(id, 1000);
    await fiar(id, 0, 'pagado');
    await fiar(otro.id, 700);
    const { body } = await llamar('get', `/fiados?clienteId=${id}&estado=pendiente`);
    expect(body).toEqual([
      {
        id: fiadoId, ventaId: expect.any(String), clienteId: id, montoOriginal: 1000, devuelto: 0,
        saldoPendiente: 1000, estado: 'pendiente', fecha: expect.any(String), abonos: [],
      },
    ]);
    expect((await llamar('get', '/fiados')).body).toHaveLength(3);
  });

  it('un abono baja la deuda, entra a la caja y al completarla queda pagada', async () => {
    await base.db.exec('insert into caja_diaria default values');
    const { id } = await crear();
    const fiadoId = await fiar(id, 1000);

    const primero = await llamar('post', `/fiados/${fiadoId}/abonos`, { monto: 400, notas: ' Parte ' });
    expect(primero.status).toBe(201);
    expect(primero.body).toMatchObject({
      montoOriginal: 1000, saldoPendiente: 600, estado: 'pendiente', abonos: [{ monto: 400, notas: 'Parte' }],
    });
    const segundo = await llamar('post', `/fiados/${fiadoId}/abonos`, { monto: 600 });
    expect(segundo.body).toMatchObject({ saldoPendiente: 0, estado: 'pagado' });
    // El más reciente primero.
    expect(segundo.body.abonos.map((a: { monto: number }) => a.monto)).toEqual([600, 400]);

    const caja = (await llamar('get', '/caja/actual')).body;
    expect(caja).toMatchObject({ ingresos: 1000, efectivoEsperado: 1000 });
    expect(caja.lineas.at(-1)).toMatchObject({ descripcion: 'Abono fiado - Eva', usuario: 'Ana' });
  });

  it.each([
    [{ monto: 100_000_000 }, 'El monto no puede pasar de $99.999.999. Revisa si sobra un cero'],
    [{ monto: 1, notas: 'x'.repeat(501) }, 'El texto es muy largo: el máximo es de 500 letras'],
  ])('rechaza un abono exagerado', async (abono: { monto: number; notas?: string }, mensaje) => {
    const { id } = await crear();
    const fiadoId = await fiar(id, 1000);
    for (const [ruta, body] of [
      [`/fiados/${fiadoId}/abonos`, abono],
      ['/fiados/abonos', { ...abono, clienteId: id }],
      ['/fiados/abonos/a1/corregir', { monto: abono.monto, motivo: abono.notas }],
    ] as const) {
      const res = await llamar('post', ruta, body);
      expect(res.status).toBe(400);
      expect(res.body.error).toBe(mensaje);
    }
  });

  it('un abono con transferencia baja la deuda sin sumar efectivo a la caja', async () => {
    await base.db.exec('insert into caja_diaria default values');
    const fiadoId = await fiar((await crear()).id, 1000);
    const res = await llamar('post', `/fiados/${fiadoId}/abonos`, { monto: 400, medioPago: 'transferencia' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ saldoPendiente: 600, abonos: [{ monto: 400, medioPago: 'transferencia' }] });
    expect((await llamar('get', '/caja/actual')).body).toMatchObject({ ingresos: 0, efectivoEsperado: 0 });
  });

  it('un pago cubre varias deudas y se puede corregir completo', async () => {
    await base.db.exec('insert into caja_diaria default values');
    const { id } = await crear();
    await fiar(id, 1000);
    await fiar(id, 500);
    const res = await llamar('post', '/fiados/abonos', { clienteId: id, monto: 1200, medioPago: 'tarjeta' });
    expect(res.status).toBe(201);
    expect((await llamar('get', `/clientes/${id}`)).body.deuda).toBe(300);

    const corregido = await llamar('post', `/fiados/abonos/${res.body.pagoId}/corregir`, { monto: 200, medioPago: 'efectivo', motivo: ' Mal medio ' });
    expect(corregido.status).toBe(200);
    expect((await llamar('get', `/clientes/${id}`)).body.deuda).toBe(1300);
    const abonos = (await llamar('get', `/fiados?clienteId=${id}`)).body.flatMap((f: { abonos: object[] }) => f.abonos);
    expect(abonos).toHaveLength(3);
    expect(abonos).toContainEqual({
      id: expect.any(String), pagoId: corregido.body.pagoId, monto: 200, fecha: expect.any(String), notas: null,
      medioPago: 'efectivo', usuario: 'Ana', anulado: null,
    });
    expect(abonos).toContainEqual(expect.objectContaining({ pagoId: res.body.pagoId, anulado: { por: 'Ana', motivo: 'Mal medio' } }));

    await llamar('post', `/fiados/abonos/${corregido.body.pagoId}/corregir`, { monto: 0 });
    expect((await llamar('get', `/clientes/${id}`)).body.deuda).toBe(1500);
  });

  it.each([[{ monto: -1 }], [{ monto: 'x' }], [{}], [{ monto: 100, medioPago: 'fiado' }]])('no corrige con %o', async (cuerpo) => {
    expect((await llamar('post', `/fiados/abonos/${NO_EXISTE}/corregir`, cuerpo)).status).toBe(400);
  });

  it('una deuda no se abona con otro fiado', async () => {
    const fiadoId = await fiar((await crear()).id, 1000);
    const res = await llamar('post', `/fiados/${fiadoId}/abonos`, { monto: 400, medioPago: 'fiado' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('El abono se paga con efectivo, tarjeta o transferencia');
  });

  it.each([
    [0, 'El monto del abono debe ser mayor a cero'],
    [1001, 'El abono supera el saldo pendiente'],
    [1000, 'No hay una caja abierta hoy para registrar el abono'],
  ])('rechaza un abono de %i sin caja abierta', async (monto, mensaje) => {
    const { id } = await crear();
    const res = await llamar('post', `/fiados/${await fiar(id, 1000)}/abonos`, { monto });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(mensaje);
  });
});
