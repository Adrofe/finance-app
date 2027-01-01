import type { Startup } from '../hooks/useStartup';
import { BrandMark } from './BrandMark';

type StartupScreenProps = Omit<Startup, 'ready'>;

export function StartupScreen({ services, progress, slow, skip }: StartupScreenProps) {
  const upCount = services.filter(service => service.up).length;
  const missing = services.filter(service => !service.up).map(service => service.label).join(', ');

  return (
    <div className="auth-page startup">
      <div className="auth-card">
        <BrandMark />
        <h1>Arrancando la aplicación</h1>
        <p>Los servicios se están iniciando. Entrarás automáticamente cuando estén todos listos.</p>

        <div
          className="startup-bar"
          role="progressbar"
          aria-label="Servicios listos"
          aria-valuemin={0}
          aria-valuemax={services.length}
          aria-valuenow={upCount}
          aria-valuetext={`${upCount} de ${services.length} servicios listos`}
        >
          <span style={{ width: `${progress * 100}%` }} />
        </div>
        <p className="startup-count">{upCount} de {services.length} servicios listos</p>

        <ul className="startup-list">
          {services.map(({ id, label, up }) => (
            <li key={id} className={up ? 'ready' : undefined}>
              {label}
              <span>{up ? 'Listo' : 'Arrancando…'}</span>
            </li>
          ))}
        </ul>

        {slow && (
          <>
            <p role="status">Está tardando más de lo normal. Puedes entrar ya, pero dará errores lo que dependa de: {missing}.</p>
            <button className="btn secondary" type="button" onClick={skip}>Entrar sin esperar</button>
          </>
        )}
      </div>
    </div>
  );
}
