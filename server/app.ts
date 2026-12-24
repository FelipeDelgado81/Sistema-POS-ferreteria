import path from 'node:path';
import express, { type Express, type RequestHandler } from 'express';
import { createHttpError, errorHandler } from './lib/http';
import healthRouter from './routes/health';
import sesionRouter from './routes/sesion';
import usuariosRouter from './routes/usuarios';
import categoriasRouter from './routes/categorias';
import productosRouter from './routes/productos';
import clientesRouter from './routes/clientes';
import proveedoresRouter from './routes/proveedores';
import ingresosRouter from './routes/ingresos';
import ventasRouter from './routes/ventas';
import cotizacionesRouter from './routes/cotizaciones';
import cajaRouter from './routes/caja';
import fiadosRouter from './routes/fiados';
import dashboardRouter from './routes/dashboard';
import reportesRouter from './routes/reportes';
import panelRouter from './routes/panel';
import respaldoRouter from './routes/respaldo';
import boletasRouter from './routes/boletas';
import impresoraRouter from './routes/impresora';

const noEncontrado: RequestHandler = (_req, res) => {
  res.status(404).json({ error: 'Ruta no encontrada' });
};

// Una página de internet puede apuntar su propia dirección a este computador. El navegador le
// daría acceso al sistema como si fuera parte de ella, pero la delata el nombre con que llega.
const soloEsteComputador: RequestHandler = (req, _res, next) => {
  const propio = ['127.0.0.1', 'localhost'].includes(req.hostname);
  next(propio ? undefined : createHttpError(403, 'Entra desde http://127.0.0.1:3001'));
};

// La web compilada con `npm run build`. En desarrollo la entrega Vite.
const WEB = path.resolve(import.meta.dirname, '../dist');

export function createApp(web = WEB): Express {
  const app = express();

  app.use(soloEsteComputador);
  // El ingreso va antes y con su propio límite: es lo único que lee datos de quien no ha entrado.
  app.use('/api/sesion', express.json({ limit: '10kb' }), sesionRouter);
  // El límite es alto por la importación de productos.
  app.use(express.json({ limit: '10mb' }));

  app.use('/api/health', healthRouter);
  app.use('/api/usuarios', usuariosRouter);
  app.use('/api/categorias', categoriasRouter);
  app.use('/api/productos', productosRouter);
  app.use('/api/clientes', clientesRouter);
  app.use('/api/proveedores', proveedoresRouter);
  app.use('/api/ingresos', ingresosRouter);
  app.use('/api/ventas', ventasRouter);
  app.use('/api/cotizaciones', cotizacionesRouter);
  app.use('/api/caja', cajaRouter);
  app.use('/api/fiados', fiadosRouter);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/reportes', reportesRouter);
  app.use('/api/panel', panelRouter);
  app.use('/api/respaldo', respaldoRouter);
  app.use('/api/boletas', boletasRouter);
  app.use('/api/impresora', impresoraRouter);
  app.use('/api', noEncontrado);

  // Los archivos de /assets cambian de nombre en cada versión, así que se pueden
  // guardar para siempre. index.html no: si no, se seguiría viendo la versión anterior.
  app.use('/assets', express.static(path.join(web, 'assets'), { immutable: true, maxAge: '1y' }), noEncontrado);
  app.use(express.static(web, { index: false }));
  app.get('/{*ruta}', (_req, res) => {
    res.sendFile('index.html', { root: web, cacheControl: false, headers: { 'Cache-Control': 'no-cache' } });
  });

  app.use(errorHandler);

  return app;
}
