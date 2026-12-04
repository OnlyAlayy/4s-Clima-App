import { Routes, Route, Navigate } from 'react-router-dom';
import { create } from 'zustand';
import { supabase } from '@4s-clima/shared/supabase';
import { useEffect } from 'react';
import { useDarkMode } from './hooks/useDarkMode';

// Layout
import AdminLayout from './components/layout/AdminLayout';

// Pages
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import CalendarPage from './pages/CalendarPage';
import WorkOrdersPage from './pages/WorkOrdersPage';
import WorkOrderDetailPage from './pages/WorkOrderDetailPage';
import ClientsPage from './pages/ClientsPage';
import ClientDetailsPage from './pages/ClientDetailsPage';
import TechniciansPage from './pages/TechniciansPage';
import ExtrasPage from './pages/ExtrasPage';
import FinancesPage from './pages/FinancesPage';
import AttendancePage from './pages/AttendancePage';
import LeadsPage from './pages/LeadsPage';
import QuotesPage from './pages/QuotesPage';
import PublicEquipmentPortalPage from './pages/PublicEquipmentPortalPage';

let authListenerRegistered = false;

/**
 * Store de auth del admin (inline para simplicidad).
 */
export const useAdminAuth = create((set, get) => ({
  user: null,
  profile: null,
  isLoading: true,

  initialize: async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user) {
        const { data: profile } = await supabase
          .from('users')
          .select('*')
          .eq('id', session.user.id)
          .in('role', ['admin', 'owner'])
          .single();

        if (profile && profile.active !== false) {
          set({ user: session.user, profile, isLoading: false });
        } else {
          await supabase.auth.signOut();
          set({ user: null, profile: null, isLoading: false });
        }
      } else {
        set({ user: null, profile: null, isLoading: false });
      }
    } catch (err) {
      console.warn('Auth init:', err);
      set({ isLoading: false });
    }

    if (!authListenerRegistered) {
      authListenerRegistered = true;
      supabase.auth.onAuthStateChange(async (event, session) => {
        const current = get();

        if (event === 'SIGNED_IN' && session?.user) {
          // Al volver de otra pestaña del navegador, Supabase re-emite SIGNED_IN.
          // Si ya tenemos sesión y perfil cargados para el mismo usuario, actualizamos en segundo plano
          // sin activar isLoading para no desmontar formularios o modales abiertos.
          if (current.user?.id === session.user.id && current.profile) {
            if (current.isLoading || current.user?.email !== session.user.email) {
              set({ user: session.user, isLoading: false });
            }
            return;
          }

          const { data: profile } = await supabase
            .from('users')
            .select('*')
            .eq('id', session.user.id)
            .in('role', ['admin', 'owner'])
            .single();
          if (profile && ['admin', 'owner'].includes(profile.role) && profile.active !== false) {
            set({ user: session.user, profile, isLoading: false });
          } else {
            await supabase.auth.signOut();
            set({ user: null, profile: null, isLoading: false });
          }
        } else if (event === 'TOKEN_REFRESHED' && session?.user) {
          if (current.user?.id === session.user.id) {
            set({ user: session.user });
          }
        } else if (event === 'SIGNED_OUT') {
          set({ user: null, profile: null, isLoading: false });
        }
      });
    }
  },

  login: async (email, password) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return { success: false, error: error.message };

    const { data: profile } = await supabase
      .from('users')
      .select('*')
      .eq('id', data.user.id)
      .in('role', ['admin', 'owner'])
      .single();

    if (!profile) {
      await supabase.auth.signOut();
      return { success: false, error: 'No tenés permisos de administrador.' };
    }

    if (!profile.active) {
      await supabase.auth.signOut();
      return { success: false, error: 'Tu cuenta ha sido desactivada por el propietario.' };
    }

    set({ user: data.user, profile });
    return { success: true };
  },

  logout: async () => {
    await supabase.auth.signOut();
    set({ user: null, profile: null });
  },
}));

function ProtectedRoute({ children }) {
  const { user, profile, isLoading, logout } = useAdminAuth();

  if (isLoading || (user && !profile)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-4 border-brand-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-gray-400 text-sm">Cargando panel...</p>
        </div>
      </div>
    );
  }

  if (!user || !profile || !['admin', 'owner'].includes(profile.role)) {
    if (user && (!profile || profile.role === 'tecnico')) {
      logout();
    }
    return <Navigate to="/login" replace />;
  }

  return children;
}

export default function App() {
  const initialize = useAdminAuth((s) => s.initialize);
  useDarkMode();

  useEffect(() => {
    initialize();
  }, [initialize]);

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/qr/:code" element={<PublicEquipmentPortalPage />} />
      <Route
        element={
          <ProtectedRoute>
            <AdminLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<DashboardPage />} />
        <Route path="calendario" element={<CalendarPage />} />
        <Route path="ordenes" element={<WorkOrdersPage />} />
        <Route path="ordenes/:id" element={<WorkOrderDetailPage />} />
        <Route path="clientes" element={<ClientsPage />} />
        <Route path="clientes/:id" element={<ClientDetailsPage />} />
        <Route path="tecnicos" element={<TechniciansPage />} />
        <Route path="asistencia" element={<AttendancePage />} />
        <Route path="quotes" element={<QuotesPage />} />
        <Route path="presupuestos" element={<Navigate to="/quotes" replace />} />
        <Route path="leads" element={<LeadsPage />} />
        <Route path="extras" element={<ExtrasPage />} />
        <Route path="finanzas" element={<FinancesPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
