import type { Linea } from './ticket';

// ESC/POS es el lenguaje que entienden casi todas las impresoras de ticket, de cualquier marca.
const ESC = 0x1b;
const GS = 0x1d;

// Parte limpio, sale del modo de letras chinas que traen algunas y elige la tabla 850, que tiene
// las letras del español.
const INICIO = [ESC, 0x40, 0x1c, 0x2e, ESC, 0x74, 2];
// Avanza hasta la cuchilla y corta. Una impresora sin cuchilla solo avanza.
const CORTAR = [GS, 0x56, 66, 0];

// El cajón va conectado a la impresora. Según el cable usa uno de dos contactos: se activan ambos.
export const ABRIR_CAJON = Buffer.from([0, 1].flatMap((contacto) => [ESC, 0x70, contacto, 25, 250]));

// Desde la posición 128 de la tabla 850. El punto marca lo que aquí no se usa.
const TABLA_850 =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒ' +
  'áíóúñÑªº¿®¬½¼¡«».....ÁÂÀ©....¢¥.' +
  '......ãÃ.......¤ðÐÊËÈ.ÍÎÏ....¦Ì.' +
  'ÓßÔÒõÕµþÞÚÛÙýÝ¯´.±.¾¶§÷¸°¨·¹³²..';

const PARECIDOS: Record<string, string> = {
  '“': '"', '”': '"', '″': '"', '‘': "'", '’': "'", '′': "'", '–': '-', '—': '-', '…': '...',
};
const SIN_TILDES: Record<string, string> = {
  '×': 'x', '½': '1/2', '¼': '1/4', '¾': '3/4', '°': 'o', 'º': 'o', 'ª': 'a', '¡': '', '¿': '', '²': '2', '³': '3', 'ø': 'o', 'Ø': 'O',
};

function letra(original: string, sinTildes: boolean): number[] {
  const c = PARECIDOS[original] ?? original;
  if (c.length > 1 || (c >= ' ' && c <= '~')) return [...Buffer.from(c, 'latin1')];
  // Las órdenes son letras invisibles: un nombre de producto no puede traer ninguna.
  if (/[\p{Cc}\p{Zs}]/u.test(c)) return [0x20];
  if (!sinTildes) {
    const posicion = TABLA_850.indexOf(c);
    if (posicion >= 0) return [128 + posicion];
  }
  const simple = SIN_TILDES[c] ?? c.normalize('NFD').replace(/\p{M}/gu, '');
  return /^[ -~]*$/.test(simple) ? [...Buffer.from(simple, 'latin1')] : [0x3f];
}

export function aEscPos(lineas: Linea[], { sinTildes = false }: { sinTildes?: boolean }): Buffer {
  return Buffer.from([
    ...INICIO,
    ...lineas.flatMap(({ texto, centro, negrita, grande }) => [
      ESC, 0x61, centro ? 1 : 0,
      ESC, 0x45, negrita ? 1 : 0,
      GS, 0x21, grande ? 0x11 : 0,
      ...[...texto.normalize('NFC')].flatMap((c) => letra(c, sinTildes)),
      0x0a,
    ]),
    ...CORTAR,
  ]);
}
