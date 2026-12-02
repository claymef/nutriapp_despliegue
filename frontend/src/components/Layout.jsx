import { useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import {
  Apple,
  UtensilsCrossed,
  Activity,
  CalendarDays,
  Users,
  LogOut,
  KeyRound,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../api/client';

export default function Layout() {
  const location = useLocation();
  const { user, roleLabel, isAdmin, logout } = useAuth();

  const [isPwdModalOpen, setIsPwdModalOpen] = useState(false);
  const [pwdForm, setPwdForm] = useState({ current_password: '', new_password: '' });
  const [pwdSaving, setPwdSaving] = useState(false);

  const navItems = [
    { name: 'Alimentos', path: '/', icon: Apple },
    { name: 'Recetas', path: '/recipes', icon: UtensilsCrossed },
    { name: 'Menús', path: '/menus', icon: CalendarDays },
    ...(isAdmin ? [{ name: 'Usuarios', path: '/users', icon: Users }] : []),
  ];

  const handleChangeOwnPassword = async (e) => {
    e.preventDefault();
    setPwdSaving(true);
    try {
      await apiClient.post('/auth/change-password', pwdForm);
      alert('Tu contraseña se actualizó correctamente.');
      setIsPwdModalOpen(false);
      setPwdForm({ current_password: '', new_password: '' });
    } catch (error) {
      alert(error.response?.data?.detail || 'Error al cambiar la contraseña.');
    } finally {
      setPwdSaving(false);
    }
  };

  const displayName = user?.first_name?.trim() || user?.username || 'Usuario';

  return (
    <div className="flex h-screen bg-slate-50">
      {/* Sidebar */}
      <aside className="w-64 bg-[#1A365D] text-white flex flex-col">
        <div className="p-6 border-b border-blue-800">
          <div className="flex items-center gap-2 mb-2">
            <Activity className="w-8 h-8 text-blue-400" />
            <h1 className="text-2xl font-bold">NutriApp</h1>
          </div>
          <p className="text-xs text-blue-200">Sistema de Planificación Nutricional</p>
        </div>

        <nav className="flex-1 p-4 space-y-2">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = location.pathname === item.path;
            return (
              <Link
                key={item.name}
                to={item.path}
                className={`flex items-center gap-3 px-4 py-3 rounded-lg transition-colors ${
                  isActive ? 'bg-[#2B6CB0] text-white' : 'text-slate-300 hover:bg-blue-900'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="font-semibold">{item.name}</span>
              </Link>
            );
          })}
        </nav>

        {/* Tarjeta de usuario y sesión */}
        <div className="p-4 border-t border-blue-800/80 bg-[#142948] space-y-3">
          <div>
            <p className="text-sm font-bold text-white truncate">{displayName}</p>
            <span className="inline-block mt-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-200 border border-blue-400/30">
              {roleLabel}
            </span>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setIsPwdModalOpen(true)}
              className="flex-1 flex items-center justify-center gap-1.5 text-xs bg-blue-900/70 hover:bg-blue-800 text-blue-100 py-2 rounded-lg font-medium transition-colors"
              title="Cambiar mi contraseña"
            >
              <KeyRound className="w-3.5 h-3.5" /> Clave
            </button>
            <button
              type="button"
              onClick={logout}
              className="flex-1 flex items-center justify-center gap-1.5 text-xs bg-red-600/80 hover:bg-red-600 text-white py-2 rounded-lg font-semibold transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" /> Salir
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col overflow-hidden">
        <header className="bg-white shadow-sm h-16 flex items-center justify-between px-8">
          <h2 className="text-xl font-bold text-slate-800">
            {navItems.find((i) => i.path === location.pathname)?.name || 'Dashboard'}
          </h2>
          <span className="text-xs text-slate-500 font-medium">
            Sesión: <strong className="text-slate-700">{user?.username}</strong> ({roleLabel})
          </span>
        </header>
        <div className="flex-1 overflow-auto p-8">
          <Outlet />
        </div>
      </main>

      {/* Modal Cambiar Propia Contraseña */}
      {isPwdModalOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-sm overflow-hidden">
            <div className="flex justify-between items-center p-5 border-b border-slate-200">
              <h3 className="text-base font-bold text-slate-800">Cambiar Mi Contraseña</h3>
              <button onClick={() => setIsPwdModalOpen(false)}>
                <X className="w-5 h-5 text-slate-400 hover:text-slate-600" />
              </button>
            </div>
            <form onSubmit={handleChangeOwnPassword} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Contraseña actual
                </label>
                <input
                  type="password"
                  required
                  value={pwdForm.current_password}
                  onChange={(e) =>
                    setPwdForm({ ...pwdForm, current_password: e.target.value })
                  }
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nueva contraseña (mín. 6 caracteres)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={pwdForm.new_password}
                  onChange={(e) => setPwdForm({ ...pwdForm, new_password: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsPwdModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 rounded-lg text-sm font-semibold text-slate-600"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={pwdSaving}
                  className="px-4 py-2 bg-[#2B6CB0] text-white rounded-lg text-sm font-semibold hover:bg-[#1A365D] disabled:opacity-50"
                >
                  {pwdSaving ? 'Guardando...' : 'Actualizar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}