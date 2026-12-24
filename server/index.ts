import { createApp } from './app';
import { programarBoletas } from './lib/boleta/programar';
import { programarResumen } from './lib/resumen';

const port = process.env.PORT ? Number(process.env.PORT) : 3001;

// 127.0.0.1: solo se puede entrar desde este mismo computador, no desde la red.
createApp().listen(port, '127.0.0.1', (error) => {
  if (error) throw error;
  console.log(`${new Date().toISOString()} Sistema disponible en http://127.0.0.1:${port}`);
  programarResumen();
  programarBoletas();
});
