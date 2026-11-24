import { request } from './restClient.js';

export const adminApi = {
  login: (email, password) =>
    request('/auth/login', { method: 'POST', body: { email, password } }),

  listarUsuarios: () => request('/usuarios/'),
  listarAsignacionesActivas: () => request('/asignaciones/activas'),
  crearUsuario: (payload) => request('/usuarios/', { method: 'POST', body: payload }),

  asignarVehiculo: (payload) => request('/asignaciones/', { method: 'POST', body: payload }),
  revocarVehiculo: (payload) => request('/asignaciones/revocar', { method: 'POST', body: payload }),
  listarAsignacionesUsuario: (idUsuario) => request(`/asignaciones/usuario/${idUsuario}`),

  crearSesionInvitado: (payload) =>
    request('/invitados/sesion', { method: 'POST', body: payload }),
  obtenerSesionInvitado: (tokenSesion) =>
    request(`/invitados/sesion/${encodeURIComponent(tokenSesion)}`),
  cerrarSesionInvitado: (tokenSesion, estado = 'TERMINADA') =>
    request(`/invitados/sesion/${encodeURIComponent(tokenSesion)}/cerrar`, {
      method: 'POST',
      body: { estado },
    }),

  listarAuditoria: ({ limite = 50, idUsuario = null, entidad = null } = {}) => {
    const params = new URLSearchParams({ limite: String(limite) });
    if (idUsuario !== null && idUsuario !== undefined) params.set('id_usuario', String(idUsuario));
    if (entidad) params.set('entidad', entidad);
    return request(`/auditoria/?${params.toString()}`);
  },
};