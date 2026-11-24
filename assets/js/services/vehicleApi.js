import { CONFIG } from '../config.js';
import { request } from './restClient.js';

export const vehicleApi = {
  // Vehículos
  obtenerVehiculo: (id) => request(`/vehiculos/${id}`),
  listarVehiculos: () => request('/vehiculos/'),
  listarMisVehiculos: (idUsuario) => request(`/vehiculos/mios?id_usuario=${encodeURIComponent(idUsuario)}`),
  listarCatalogo: () => request('/vehiculos/catalogo'),
  crearVehiculo: (payload) => request('/vehiculos/', { method: 'POST', body: payload }),
  actualizarVehiculo: (id, payload) => request(`/vehiculos/${id}`, { method: 'PUT', body: payload }),
  eliminarVehiculo: (id) => request(`/vehiculos/${id}`, { method: 'DELETE' }),

  // Comandos
  listarComandos: (id) => request(`/comandos/vehiculo/${id}`),
  crearComando: (payload) => request('/comandos/', { method: 'POST', body: payload }),
  actualizarComando: (idComando, payload) => request(`/comandos/${idComando}`, { method: 'PUT', body: payload }),
  eliminarComando: (idComando) => request(`/comandos/${idComando}`, { method: 'DELETE' }),

  // Demos y Movimientos
  listarDemos: (id) => request(`/demos/vehiculo/${id}`),
  listarDemosVisibles: (id, idUsuario) =>
    request(`/demos/vehiculo/${id}/visibles?id_usuario=${encodeURIComponent(idUsuario)}`),
  crearDemo: (payload) => request('/demos/', { method: 'POST', body: payload }),
  actualizarDemo: (idDemo, payload) => request(`/demos/${idDemo}`, { method: 'PUT', body: payload }),
  eliminarDemo: (idDemo) => request(`/demos/${idDemo}`, { method: 'DELETE' }),
  agregarMovimientoDemo: (payload) => request('/demos/movimientos', { method: 'POST', body: payload }),
  obtenerMovimientosDemo: (idDemo) => request(`/demos/${idDemo}/movimientos`),
  actualizarMovimientoDemo: (idMov, payload) =>
    request(`/demos/movimientos/${idMov}`, { method: 'PUT', body: payload }),
  eliminarMovimientoDemo: (idMov) =>
    request(`/demos/movimientos/${idMov}`, { method: 'DELETE' }),

  // Control y Monitoreo
  obtenerEstado: (id, opts = {}) => request(`/vehiculos/${id}/estado`, opts),
  obtenerHistorial: (id, opts = {}) => request(`/vehiculos/${id}/historial/ultimos-10`, opts),
  enviarMovimiento: (id, idComando, opts = {}) =>
    request('/vehiculos/estado', {
      method: 'POST',
      body: { id_vehiculo: id, id_comando: idComando, conectado: true },
      ...opts,
    }),
  iniciarDemo: (id, idDemo) =>
    request(`/vehiculos/${id}/demo/iniciar`, { method: 'POST', body: { id_demo: idDemo } }),
  cancelarDemo: (id) => request(`/vehiculos/${id}/demo/cancelar`, { method: 'POST' }),

  // Salud
  salud: () => request(CONFIG.HEALTH_PATH, { timeout: CONFIG.HEALTH_TIMEOUT_MS }),
  saludBD: () => request(CONFIG.DB_HEALTH_PATH, { timeout: CONFIG.HEALTH_TIMEOUT_MS }),
};