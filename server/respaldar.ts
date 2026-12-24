// Uso: npm run respaldar
// Termina con código 1 si no hubo respaldo, y con 2 si solo faltó la segunda copia.
// En la ferretería lo ejecuta Windows cada hora (ver instalacion/instalar.ps1).
import { getRequiredEnv } from './lib/env';
import { respaldar } from './lib/respaldo';

const hora = () => new Date().toISOString();

try {
  const copia = process.env.RESPALDO_COPIA;
  const { archivo, errorCopia } = await respaldar({ url: getRequiredEnv('DATABASE_URL'), copia });
  console.log(`${hora()} Respaldo guardado en ${archivo}`);
  if (errorCopia) {
    console.error(`${hora()} No se pudo hacer la segunda copia en ${copia}: ${errorCopia}`);
    process.exit(2);
  }
} catch (err) {
  console.error(`${hora()} ${(err as Error).message}`);
  process.exit(1);
}
