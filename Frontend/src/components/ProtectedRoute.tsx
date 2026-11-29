import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import LoadingOverlay from './LoadingOverlay';

interface ProtectedRouteProps {
  children: React.ReactNode;
  /** Optional condition for additional checks (e.g., is_admin, temMercado) */
  condition?: boolean;
  /** Where to redirect if condition fails but user is logged in */
  fallbackPath?: string;
}

/**
 * Wrapper for routes that require authentication.
 * Saves the current location to sessionStorage before redirecting to login,
 * so the user can be returned to their intended destination after logging in.
 */
export default function ProtectedRoute({ 
  children, 
  condition = true, 
  fallbackPath = '/perfil' 
}: ProtectedRouteProps) {
  const { usuario, carregando } = useAuth();
  const location = useLocation();

  if (carregando) {
    return <LoadingOverlay mensagem="Carregando..." />;
  }

  if (!usuario) {
    // Save the current path so we can redirect back after login
    sessionStorage.setItem('posLoginDestino', location.pathname + location.search);
    return <Navigate to="/auth" replace />;
  }

  if (!condition) {
    // User is logged in but doesn't meet additional condition (e.g., not admin)
    return <Navigate to={fallbackPath} replace />;
  }

  return <>{children}</>;
}