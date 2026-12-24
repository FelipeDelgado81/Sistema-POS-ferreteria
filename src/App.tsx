import { type ReactNode } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import Layout from './components/layout/Layout';
import Dashboard from './pages/dashboard/Dashboard';
import Panel from './pages/panel/Panel';
import Inventario from './pages/inventario/Inventario';
import POS from './pages/ventas/POS';
import Historial from './pages/ventas/Historial';
import Cotizaciones from './pages/cotizaciones/Cotizaciones';
import Clientes from './pages/clientes/Clientes';
import Proveedores from './pages/proveedores/Proveedores';
import Caja from './pages/caja/Caja';
import Reportes from './pages/reportes/Reportes';
import Usuarios from './pages/usuarios/Usuarios';
import ImpresoraPage from './pages/impresora/Impresora';
import Login from './pages/auth/Login';
import { useAuth } from './hooks/useAuth';

function PrivateRoute({ children }: { children: ReactNode }) {
  const { isAuthenticated, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-asr-background">
        <div className="w-8 h-8 border-2 border-asr-border border-t-asr-primary rounded-full animate-spin" />
      </div>
    );
  }
  return isAuthenticated ? children : <Navigate to="/login" replace />;
}

function AdminRoute({ children }: { children: ReactNode }) {
  const { esAdmin, loading } = useAuth();
  if (loading) return null;
  return esAdmin ? children : <Navigate to="/ventas" replace />;
}

// La ganancia es solo para administradores: el vendedor ve el resumen de siempre.
function Inicio() {
  const { esAdmin, loading } = useAuth();
  if (loading) return null;
  return esAdmin ? <Panel /> : <Dashboard />;
}

function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/" element={<PrivateRoute><Layout /></PrivateRoute>}>
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="dashboard" element={<Inicio />} />
        <Route path="inventario" element={<Inventario />} />
        <Route path="ventas" element={<POS />} />
        <Route path="historial" element={<Historial />} />
        <Route path="cotizaciones" element={<Cotizaciones />} />
        <Route path="clientes" element={<Clientes />} />
        <Route path="proveedores" element={<Proveedores />} />
        <Route path="caja" element={<Caja />} />
        <Route path="reportes" element={<AdminRoute><Reportes /></AdminRoute>} />
        <Route path="usuarios" element={<AdminRoute><Usuarios /></AdminRoute>} />
        <Route path="impresora" element={<AdminRoute><ImpresoraPage /></AdminRoute>} />
      </Route>
    </Routes>
  );
}

export default App;
