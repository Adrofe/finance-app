import axios from 'axios';

import { isKeycloakUp } from './authService';

export const SERVICES = [
  { id: 'keycloak', label: 'Acceso' },
  { id: 'banking', label: 'Cuentas y movimientos' },
  { id: 'investments', label: 'Inversiones' },
  { id: 'wealth', label: 'Patrimonio' },
  { id: 'budget', label: 'Presupuestos' }
] as const;

export type ServiceId = (typeof SERVICES)[number]['id'];

// Its own client, because the shared one adds the token and renews it, which needs Keycloak to be up
const client = axios.create({ timeout: 8000 });

/**
 * Any answer of the service itself means that it has started, even a 401. Until then, the proxies
 * in between answer with a 5xx.
 */
export async function isServiceUp(id: ServiceId): Promise<boolean> {
  if (id === 'keycloak') return isKeycloakUp();
  try {
    await client.get(`/v1/api/status/${id}`, { validateStatus: status => status < 500 });
    return true;
  } catch {
    return false;
  }
}
