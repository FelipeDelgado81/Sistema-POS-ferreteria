import path from 'node:path';
import express, { type Express, type RequestHandler } from 'express';
import { errorHandler } from './lib/http';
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

// La web compilada con `npm run build`. En desarrollo la entrega Vite.
const WEB = path.resolve(import.meta.dirname, '../dist');

export function createApp(web = WEB): Express {
  const app = express();

  app.use(express.json({ limit: '10mb' }));

  app.use('/api/health', healthRouter);
  app.use('/api/sesion', sesionRouter);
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
