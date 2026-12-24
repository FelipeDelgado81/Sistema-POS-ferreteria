const normalizar = (texto: string) =>
  texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();

// Deja los elementos donde aparece cada palabra buscada, en cualquier orden y
// sin importar tildes ni mayúsculas.
export function filtrarPorTexto<T>(lista: T[], texto: string, contenido: (item: T) => string): T[] {
  const palabras = normalizar(texto).split(/\s+/).filter(Boolean);
  if (palabras.length === 0) return lista;
  return lista.filter((item) => {
    const donde = normalizar(contenido(item));
    return palabras.every((palabra) => donde.includes(palabra));
  });
}
