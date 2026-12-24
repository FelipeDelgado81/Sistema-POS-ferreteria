import { useQuery } from '@tanstack/react-query';
import { TriangleAlert } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { getAvisoRespaldo } from '@/services/respaldoService';

// Un respaldo que deja de hacerse no se nota hasta que hace falta: por eso se avisa.
export default function AvisoRespaldo() {
  const { esAdmin } = useAuth();
  const { data: aviso } = useQuery({
    queryKey: ['respaldo'],
    queryFn: getAvisoRespaldo,
    enabled: esAdmin,
    refetchInterval: 10 * 60 * 1000,
  });
  if (!esAdmin || !aviso) return null;

  return (
    <div role="alert" className="flex items-center gap-2 px-6 py-2 bg-amber-50 border-b border-amber-200 text-sm text-amber-900">
      <TriangleAlert className="h-4 w-4 shrink-0" />
      {aviso}
    </div>
  );
}
