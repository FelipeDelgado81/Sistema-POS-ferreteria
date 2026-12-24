import { useState } from 'react';
import { cn } from '@/lib/utils';
import { cantidadValida, leerDecimal, numeroCantidad, redondearCantidad } from '@/lib/cantidades';
import type { CartItem } from '@/types';

interface CantidadInputProps {
  item: CartItem;
  onChange: (cantidad: number) => void;
}

export default function CantidadInput({ item, onChange }: CantidadInputProps) {
  const [texto, setTexto] = useState(() => numeroCantidad(item.quantity));
  // Mientras se escribe se respeta el texto («1,» o vacío). Si la cantidad cambió
  // por otro lado, como los botones, manda la cantidad.
  const visible = leerDecimal(texto) === item.quantity ? texto : numeroCantidad(item.quantity);
  const valida = cantidadValida(item.quantity, item);

  const sumar = (paso: number) => {
    const nueva = redondearCantidad(item.quantity + paso);
    if (nueva > 0 && nueva <= item.stock) onChange(nueva);
  };

  return (
    <div
      className={cn(
        'flex items-center bg-white border rounded-md',
        valida ? 'border-slate-200' : 'border-rose-500 text-rose-600',
      )}
    >
      <button onClick={() => sumar(-1)} className="px-2 py-1 text-slate-600 hover:bg-slate-100 font-bold">
        -
      </button>
      <input
        type="text"
        inputMode="decimal"
        aria-label={`Cantidad de ${item.name}`}
        aria-invalid={!valida}
        value={visible}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          setTexto(e.target.value);
          onChange(leerDecimal(e.target.value));
        }}
        className="w-16 text-center text-sm font-medium py-1 focus:outline-none focus:bg-orange-50"
      />
      <button onClick={() => sumar(1)} className="px-2 py-1 text-slate-600 hover:bg-slate-100 font-bold">
        +
      </button>
    </div>
  );
}
