import { isAxiosError } from 'axios';

// Mensaje legible de un error, priorizando el que envía la API.
export function extractError(err: unknown): string {
  if (isAxiosError(err)) return err.response?.data?.error ?? err.message;
  if (err instanceof Error) return err.message;
  return 'Error desconocido';
}
