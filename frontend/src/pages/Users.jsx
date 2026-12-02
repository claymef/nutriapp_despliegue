import { useState, useEffect } from 'react';
import { apiClient } from '../api/client';
import { useAuth, ROLE_LABELS } from '../context/AuthContext';
import {
  UserPlus,
  Shield,
  KeyRound,
  Pencil,
  Trash2,
  X,
  CheckCircle2,
  Ban,
} from 'lucide-react';

const ROLE_BADGE_STYLES = {
  ADMIN: 'bg-purple-100 text-purple-800 border-purple-200',
  ASISTENTE: 'bg-blue-100 text-blue-800 border-blue-200',
  COCINA: 'bg-amber-100 text-amber-800 border-amber-200',
};

const EMPTY_CREATE_FORM = {
  username: '',
  password: '',
  first_name: '',
  last_name: '',
  email: '',
  role: 'COCINA',
};

export default function Users() {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState(EMPTY_CREATE_FORM);

  const [editUser, setEditUser] = useState(null);
  const [resetTarget, setResetTarget] = useState(null);
  const [newPassword, setNewPassword] = useState('');

  useEffect(() => {
    fetchUsers();
  }, []);

  const fetchUsers = async () => {
    try {
      const res = await apiClient.get('/users/');
      setUsers(res.data);
    } catch (error) {
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    try {
      await apiClient.post('/users/', createForm);
      setIsCreateOpen(false);
      setCreateForm(EMPTY_CREATE_FORM);
      fetchUsers();
    } catch (error) {
      alert(error.response?.data?.detail || 'No se pudo crear el usuario.');
    }
  };

  const handleUpdateUser = async (e) => {
    e.preventDefault();
    if (!editUser) return;
    try {
      await apiClient.put(`/users/${editUser.id}`, {
        first_name: editUser.first_name,
        last_name: editUser.last_name,
        email: editUser.email,
        role: editUser.role,
        is_active: editUser.is_active,
      });
      setEditUser(null);
      fetchUsers();
    } catch (error) {
      alert(error.response?.data?.detail || 'No se pudo actualizar el usuario.');
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    if (!resetTarget) return;
    try {
      await apiClient.post(`/users/${resetTarget.id}/reset-password`, {
        new_password: newPassword,
      });
      alert(`Contraseña de ${resetTarget.username} restablecida.`);
      setResetTarget(null);
      setNewPassword('');
    } catch (error) {
      alert(error.response?.data?.detail || 'Error al restablecer la contraseña.');
    }
  };

  const handleDeleteUser = async (u) => {
    if (!window.confirm(`¿Eliminar definitivamente al usuario "${u.username}"?`)) return;
    try {
      await apiClient.delete(`/users/${u.id}`);
      fetchUsers();
    } catch (error) {
      alert(error.response?.data?.detail || 'No se pudo eliminar el usuario.');
    }
  };

  if (loading) return <div className="text-slate-500">Cargando usuarios...</div>;

  return (
    <div className="space-y-6">
      {/* Guía rápida de permisos */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white p-4 rounded-xl border border-purple-200 shadow-sm">
          <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-purple-100 text-purple-800">
            Administrador
          </span>
          <p className="text-xs text-slate-600 mt-2">
            Control total: gestiona usuarios, edita precios de insumos, elimina registros y accede a todos los reportes.
          </p>
        </div>
        <div className="bg-white p-4 rounded-xl border border-blue-200 shadow-sm">
          <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-800">
            Trabajador Asistente
          </span>
          <p className="text-xs text-slate-600 mt-2">
            Crea/edita insumos (sin modificar precios), recetas y menús. Genera compras y reportes, pero no puede eliminar.
          </p>
        </div>
        <div className="bg-white p-4 rounded-xl border border-amber-200 shadow-sm">
          <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800">
            Trabajador Cocina
          </span>
          <p className="text-xs text-slate-600 mt-2">
            Consulta insumos, recetas y menús en modo lectura. Descarga Hoja de Cocina y Lista de Compras sin precios ni costos.
          </p>
        </div>
      </div>

      {/* Tabla de Usuarios */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="p-6 border-b border-slate-200 flex justify-between items-center bg-slate-50">
          <div>
            <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
              <Shield className="w-5 h-5 text-[#2B6CB0]" /> Cuentas y Roles del Sistema
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Administra el acceso del personal de nutrición, logística y cocina.
            </p>
          </div>
          <button
            onClick={() => {
              setCreateForm(EMPTY_CREATE_FORM);
              setIsCreateOpen(true);
            }}
            className="flex items-center gap-2 bg-[#2B6CB0] hover:bg-[#1A365D] text-white px-4 py-2 rounded-lg font-semibold transition-colors"
          >
            <UserPlus className="w-4 h-4" /> Nuevo Usuario
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-100 text-slate-600 text-sm border-b border-slate-200">
                <th className="p-4 font-semibold">Usuario</th>
                <th className="p-4 font-semibold">Nombre Completo</th>
                <th className="p-4 font-semibold">Rol Asignado</th>
                <th className="p-4 font-semibold">Estado</th>
                <th className="p-4 font-semibold text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const isSelf = u.id === currentUser?.id;
                const fullName = `${u.first_name || ''} ${u.last_name || ''}`.trim();
                return (
                  <tr key={u.id} className="border-b border-slate-100 hover:bg-slate-50">
                    <td className="p-4 font-semibold text-slate-800">
                      {u.username}{' '}
                      {isSelf && (
                        <span className="text-[11px] bg-slate-200 text-slate-700 px-2 py-0.5 rounded-full ml-1">
                          Tú
                        </span>
                      )}
                    </td>
                    <td className="p-4 text-sm text-slate-600">
                      <div>{fullName || '—'}</div>
                      {u.email && <div className="text-xs text-slate-400">{u.email}</div>}
                    </td>
                    <td className="p-4">
                      <span
                        className={`text-xs font-bold px-2.5 py-1 rounded-full border ${
                          ROLE_BADGE_STYLES[u.role] || 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {ROLE_LABELS[u.role] || u.role}
                      </span>
                    </td>
                    <td className="p-4">
                      {u.is_active ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Activo
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 bg-red-50 px-2.5 py-1 rounded-full border border-red-200">
                          <Ban className="w-3.5 h-3.5" /> Inactivo
                        </span>
                      )}
                    </td>
                    <td className="p-4 flex gap-2 justify-end">
                      <button
                        onClick={() => setEditUser({ ...u })}
                        className="flex items-center gap-1 text-indigo-600 hover:bg-indigo-50 text-xs font-semibold border border-indigo-200 px-2.5 py-1.5 rounded bg-white"
                      >
                        <Pencil className="w-3.5 h-3.5" /> Editar
                      </button>
                      <button
                        onClick={() => {
                          setResetTarget(u);
                          setNewPassword('');
                        }}
                        className="flex items-center gap-1 text-amber-700 hover:bg-amber-50 text-xs font-semibold border border-amber-200 px-2.5 py-1.5 rounded bg-white"
                      >
                        <KeyRound className="w-3.5 h-3.5" /> Clave
                      </button>
                      {!isSelf && (
                        <button
                          onClick={() => handleDeleteUser(u)}
                          className="flex items-center gap-1 text-red-600 hover:bg-red-50 text-xs font-semibold border border-red-200 px-2.5 py-1.5 rounded bg-white"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Eliminar
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Crear Usuario */}
      {isCreateOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md overflow-hidden">
            <div className="flex justify-between items-center p-5 border-b border-slate-200">
              <h3 className="text-lg font-bold text-slate-800">Crear Nuevo Usuario</h3>
              <button onClick={() => setIsCreateOpen(false)}>
                <X className="w-5 h-5 text-slate-400 hover:text-slate-600" />
              </button>
            </div>
            <form onSubmit={handleCreateUser} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Usuario (Login) (*)
                </label>
                <input
                  type="text"
                  required
                  value={createForm.username}
                  onChange={(e) => setCreateForm({ ...createForm, username: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Contraseña Inicial (mín. 6 caracteres) (*)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={createForm.password}
                  onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nombres</label>
                  <input
                    type="text"
                    value={createForm.first_name}
                    onChange={(e) => setCreateForm({ ...createForm, first_name: e.target.value })}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Apellidos</label>
                  <input
                    type="text"
                    value={createForm.last_name}
                    onChange={(e) => setCreateForm({ ...createForm, last_name: e.target.value })}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Rol (*)</label>
                <select
                  value={createForm.role}
                  onChange={(e) => setCreateForm({ ...createForm, role: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  <option value="COCINA">Trabajador Cocina</option>
                  <option value="ASISTENTE">Trabajador Asistente</option>
                  <option value="ADMIN">Administrador</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
                  className="px-4 py-2 border border-slate-300 rounded-lg text-sm font-semibold text-slate-600"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#2B6CB0] text-white rounded-lg text-sm font-semibold hover:bg-[#1A365D]"
                >
                  Crear Usuario
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Editar Usuario */}
      {editUser && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md overflow-hidden">
            <div className="flex justify-between items-center p-5 border-b border-slate-200">
              <h3 className="text-lg font-bold text-slate-800">Editar: {editUser.username}</h3>
              <button onClick={() => setEditUser(null)}>
                <X className="w-5 h-5 text-slate-400 hover:text-slate-600" />
              </button>
            </div>
            <form onSubmit={handleUpdateUser} className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nombres</label>
                  <input
                    type="text"
                    value={editUser.first_name}
                    onChange={(e) => setEditUser({ ...editUser, first_name: e.target.value })}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Apellidos</label>
                  <input
                    type="text"
                    value={editUser.last_name}
                    onChange={(e) => setEditUser({ ...editUser, last_name: e.target.value })}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Rol</label>
                <select
                  value={editUser.role}
                  disabled={editUser.id === currentUser?.id}
                  onChange={(e) => setEditUser({ ...editUser, role: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white disabled:bg-slate-100"
                >
                  <option value="COCINA">Trabajador Cocina</option>
                  <option value="ASISTENTE">Trabajador Asistente</option>
                  <option value="ADMIN">Administrador</option>
                </select>
              </div>
              <label className="flex items-center gap-2 text-sm font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editUser.is_active}
                  disabled={editUser.id === currentUser?.id}
                  onChange={(e) => setEditUser({ ...editUser, is_active: e.target.checked })}
                />
                <span>Cuenta activa (puede iniciar sesión)</span>
              </label>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditUser(null)}
                  className="px-4 py-2 border border-slate-300 rounded-lg text-sm font-semibold text-slate-600"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#2B6CB0] text-white rounded-lg text-sm font-semibold hover:bg-[#1A365D]"
                >
                  Guardar Cambios
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Restablecer Contraseña */}
      {resetTarget && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-sm overflow-hidden">
            <div className="flex justify-between items-center p-5 border-b border-slate-200">
              <h3 className="text-lg font-bold text-slate-800">
                Nueva Clave: {resetTarget.username}
              </h3>
              <button onClick={() => setResetTarget(null)}>
                <X className="w-5 h-5 text-slate-400 hover:text-slate-600" />
              </button>
            </div>
            <form onSubmit={handleResetPassword} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nueva contraseña (mín. 6 caracteres)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="px-4 py-2 border border-slate-300 rounded-lg text-sm font-semibold text-slate-600"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-amber-600 text-white rounded-lg text-sm font-semibold hover:bg-amber-700"
                >
                  Actualizar Clave
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}