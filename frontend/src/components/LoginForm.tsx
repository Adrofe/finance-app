import { BrandMark } from './BrandMark';

type LoginFormProps = {
  loading: boolean;
  error: string;
  waitingForKeycloak: boolean;
  realm: string;
  onSubmit: () => Promise<void>;
};

export function LoginForm({ loading, error, waitingForKeycloak, realm, onSubmit }: LoginFormProps) {
  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await onSubmit();
  };

  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={handleSubmit}>
        <BrandMark />
        <h1>Finance App Login</h1>
        <p>Continue with Keycloak secure login (Authorization Code + PKCE).</p>

        {error && <p className="state error">{error}</p>}

        {waitingForKeycloak && (
          <p className="state" role="status">
            El servicio de acceso todavía no responde. Puede que esté arrancando: en cuanto esté listo te llevaremos al login.
          </p>
        )}

        <button className="btn primary" type="submit" disabled={loading}>
          {waitingForKeycloak ? 'Esperando al servicio de acceso…' : loading ? 'Redirecting...' : 'Login with Keycloak'}
        </button>

        <small>Realm: {realm}</small>
      </form>
    </div>
  );
}
