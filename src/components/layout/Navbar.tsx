import { User, LogOut } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';

export default function Navbar() {
  const { user, logout } = useAuth();

  return (
    <header className="h-16 bg-asr-surface border-b border-asr-border flex items-center justify-end px-6 shadow-sm z-10 sticky top-0">
      <div className="flex items-center space-x-4">
        <div className="flex items-center space-x-3">
          <div className="text-right hidden sm:block">
            <div className="text-sm font-medium text-asr-text">{user?.nombre}</div>
            <div className="text-xs text-asr-muted">Caja 01</div>
          </div>
          <div className="h-9 w-9 rounded-full bg-blue-100 flex items-center justify-center border border-blue-200 shadow-sm">
            <User className="h-5 w-5 text-asr-primary" />
          </div>
          <button 
            onClick={logout}
            className="p-2 text-asr-muted hover:text-asr-danger transition-colors rounded-full hover:bg-red-50 ml-2"
            title="Cerrar sesión"
          >
            <LogOut className="h-5 w-5" />
          </button>
        </div>
      </div>
    </header>
  );
}
