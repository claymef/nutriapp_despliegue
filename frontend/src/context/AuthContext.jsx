import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { apiClient } from '../api/client';

const AuthContext = createContext(null);

export const ROLE_LABELS = {
  ADMIN: 'Administrador',
  ASISTENTE: 'Trabajador Asistente',
  COCINA: 'Trabajador Cocina',
};

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const logout = useCallback(() => {
    localStorage.removeItem('access_token');
    localStorage.removeItem('refresh_token');
    setUser(null);
  }, []);

  const fetchCurrentUser = useCallback(async () => {
    const token = localStorage.getItem('access_token');
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }

    try {
      const res = await apiClient.get('/auth/me');
      setUser(res.data);
    } catch {
      logout();
    } finally {
      setLoading(false);
    }
  }, [logout]);

  useEffect(() => {
    fetchCurrentUser();
  }, [fetchCurrentUser]);

  useEffect(() => {
    const handleForcedLogout = () => logout();
    window.addEventListener('auth:logout', handleForcedLogout);
    return () => window.removeEventListener('auth:logout', handleForcedLogout);
  }, [logout]);

  const login = async (username, password) => {
    const res = await apiClient.post('/auth/login', { username, password });
    localStorage.setItem('access_token', res.data.access);
    localStorage.setItem('refresh_token', res.data.refresh);
    setUser(res.data.user);
    return res.data.user;
  };

  const role = user?.role || null;
  const isAdmin = role === 'ADMIN';
  const isAsistente = role === 'ASISTENTE';
  const isCocina = role === 'COCINA';

  const value = {
    user,
    role,
    roleLabel: ROLE_LABELS[role] || '',
    loading,
    isAuthenticated: Boolean(user),
    isAdmin,
    isAsistente,
    isCocina,
    // Permisos derivados de la matriz de 3 roles
    canManageUsers: isAdmin,
    canEditPrices: isAdmin,
    canDelete: isAdmin,
    canEditContent: isAdmin || isAsistente,
    canViewCosts: isAdmin || isAsistente,
    login,
    logout,
    refreshUser: fetchCurrentUser,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth debe usarse dentro de un AuthProvider');
  }
  return ctx;
}