import { createHttpError } from './http';

export function getRequiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw createHttpError(500, `Variable de entorno requerida no configurada: ${name}`);
  }
  return value;
}
