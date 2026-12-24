// Uso: npm run respaldar
// En la ferretería lo ejecuta Windows cada hora (ver instalacion/instalar.ps1).
import { getRequiredEnv } from './lib/env';
import { respaldar } from './lib/respaldo';

const hora = () => new Date().toISOString();

try {
  const archivo = await respaldar({ url: getRequiredEnv('DATABASE_URL'), copia: process.env.RESPALDO_COPIA });
  console.log(`${hora()} Respaldo guardado en ${archivo}`);
} catch (err) {
  console.error(`${hora()} ${(err as Error).message}`);
  process.exit(1);
}
