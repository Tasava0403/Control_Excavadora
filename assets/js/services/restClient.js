import { CONFIG } from '../config.js';
import { ApiError } from '../utils/errors.js';

let authToken = null;

export function setAuthToken(token) {
  authToken = token || null;
}

export function getAuthToken() {
  return authToken;
}

// Cliente HTTP genérico: URL base, encabezados, timeout, JSON y errores tipificados.
export async function request(
  path,
  { method = 'GET', body, timeout = CONFIG.REQUEST_TIMEOUT_MS, signal, token } = {}
) {
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, timeout);
  if (signal?.aborted) ctrl.abort();
  signal?.addEventListener('abort', () => ctrl.abort(), { once: true });

  const activeToken = token !== undefined ? token : authToken;
  const headers = {
    Accept: 'application/json',
    ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
  };

  try {
    const res = await fetch(CONFIG.API_BASE_URL + path, {
      method,
      signal: ctrl.signal,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new ApiError('http', `HTTP ${res.status}`, { status: res.status });
    try { return await res.json(); }
    catch (e) { throw new ApiError('invalid', 'JSON inválido', { cause: e }); }
  } catch (e) {
    if (e instanceof ApiError) throw e;
    if (e.name === 'AbortError') throw new ApiError(timedOut ? 'timeout' : 'aborted', 'Solicitud abortada');
    throw new ApiError('network', 'Error de red', { cause: e });
  } finally {
    clearTimeout(timer);
  }
}