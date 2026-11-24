import { buildWsUrl, CONFIG } from '../config.js';
import { VehicleSocket } from './wsClient.js';

// UNA sola conexión WSS compartida por CONTROL y MONITOREO.
// Los eventos JSON de otro vehículo se descartan aquí; los códigos en texto plano llegan por el
// canal del vehículo (la URL ya lo identifica).
const subs = new Set();
let socket = null;
let currentVehicleId = CONFIG.VEHICLE_ID;

const emit = (e) => subs.forEach((fn) => { try { fn(e); } catch (err) { console.error(err); } });

function createSocket(vehicleId) {
  return new VehicleSocket(buildWsUrl(vehicleId), {
    backoff: CONFIG.WS_BACKOFF,
    onStatus: (estado) => emit({ tipo: 'status', estado, id_vehiculo: vehicleId }),
    onMessage: (m) => {
      if (
        m.tipo === 'json' &&
        m.data?.id_vehiculo !== undefined &&
        Number(m.data.id_vehiculo) !== Number(currentVehicleId)
      ) {
        return;
      }
      emit({ ...m, id_vehiculo: currentVehicleId });
    },
  });
}

export const wsHub = {
  getVehicleId() {
    return currentVehicleId;
  },
  subscribe(fn) {
    subs.add(fn);
    return () => subs.delete(fn);
  },
  start(vehicleId = CONFIG.VEHICLE_ID) {
    currentVehicleId = vehicleId;
    if (socket) return;
    socket = createSocket(currentVehicleId);
    socket.connect();
  },
  setVehicleId(vehicleId) {
    if (!vehicleId || Number(vehicleId) === Number(currentVehicleId)) return;
    currentVehicleId = Number(vehicleId);
    socket = createSocket(currentVehicleId);
    socket.connect();
  },
};