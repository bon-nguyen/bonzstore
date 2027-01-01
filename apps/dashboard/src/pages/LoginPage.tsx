import { Navigate } from 'react-router-dom';
import { AdminLoginForm } from '../features/auth/components/AdminLoginForm';
import { useAuthContext } from '../features/auth/context/AuthContext';

export function LoginPage() {
  const { isAuthenticated, isLoading } = useAuthContext();

  if (!isLoading && isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-background px-4 py-8">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,hsl(var(--primary)/0.22),transparent_55%)] dark:bg-[radial-gradient(circle_at_top,hsl(var(--primary)/0.14),transparent_50%)]"
      />
      <div className="relative z-10 w-full max-w-md">
        <AdminLoginForm />
      </div>
    </div>
  );
}
