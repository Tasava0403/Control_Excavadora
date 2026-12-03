import { CONFIG, VEHICLE_DIRS, ARM_DIRS, LABELS } from './config.js';
import { store, notificar } from './state/store.js';
import { vehicleApi } from './services/vehicleApi.js';
import { adminApi } from './services/adminApi.js';
import { setAuthToken } from './services/restClient.js';
import { wsHub } from './services/wsHub.js';
import { startHealthMonitor } from './services/healthMonitor.js';
import { CommandController } from './control/commandController.js';
import { DemoController } from './control/demoController.js';
import { Joystick } from './components/joystick.js';
import { initUI } from './components/ui.js';
import { initFullscreen } from './components/fullscreen.js';
import { initNav } from './components/nav.js';
import { initMonitorView } from './components/monitorView.js';
import { initAdminView } from './components/adminView.js';
import { MonitorController } from './monitor/monitorController.js';
import { mensajeUsuario } from './utils/errors.js';
import { $, $$ } from './utils/dom.js';
import { initGesturePanel } from './components/gesturePanel.js';
import { initGyroPanel } from './components/gyroPanel.js';

let sesionUsuario = null;
let activeVehicleId = CONFIG.VEHICLE_ID;
let reservaInvitadaActiva = false;

const navCtl = initNav({
  isAuthenticated: () => Boolean(sesionUsuario),
  canControl: puedeUsarControl,
  canMonitor: () => Boolean(sesionUsuario) && sesionUsuario.rol !== 'INVITADO',
  onEnter: (v) => {
    sincronizarPermisosControl();
    if (v === 'monitoreo' && sesionUsuario?.rol !== 'INVITADO') {
      monitorCtl.activar();
      adminCtl.desactivar();
    } else if (v === 'administracion') {
      monitorCtl.desactivar();
      adminCtl.activar();
    } else {
      monitorCtl.desactivar();
      adminCtl.desactivar();
    }
  },
});

export function puedeUsarControl() {
  if (!sesionUsuario) return false;
  if (sesionUsuario.rol === 'INVITADO') return reservaInvitadaActiva;
  return true;
}

export function getActiveVehicleId() {
  return activeVehicleId;
}

const gesturePanel = initGesturePanel({
  getVehicleId: () => activeVehicleId,
  canSendReal: () => Boolean(sesionUsuario) && puedeUsarControl(),
});

const gyroPanel = initGyroPanel({
  getVehicleId: () => activeVehicleId,
  canSendReal: () => Boolean(sesionUsuario) && puedeUsarControl(),
});

wsHub.subscribe((e) => {
  gesturePanel.onWsEvent(e);
  gyroPanel.onWsEvent(e);
});

function limpiarFormularioLogin() {
  const form = document.getElementById('form-login-gate');
  const emailInput = document.getElementById('gate-email');
  const passInput = document.getElementById('gate-pass');
  form?.reset();
  if (emailInput) emailInput.value = '';
  if (passInput) passInput.value = '';
}

const demo = new DemoController();
const commands = new CommandController(demo);

function crearJoystick(id, dirId, mapa) {
  return new Joystick($(id), {
    deadzone: CONFIG.JOYSTICK_DEADZONE,
    onDirection: (d) => {
      if (!puedeUsarControl()) {
        $(dirId).textContent = 'Bloqueado';
        return;
      }
      $(dirId).textContent = d ? LABELS[mapa[d]] : 'Neutro';
      commands.joystick(mapa, d);
    },
  });
}

const joysticks = [
  crearJoystick('#joy-v', '#dir-v', VEHICLE_DIRS),
  crearJoystick('#joy-a', '#dir-a', ARM_DIRS),
];

initUI({ commands, demo, joysticks });
initFullscreen($('#btn-fs'));

function sincronizarPermisosControl() {
  const permitido = puedeUsarControl();
  gyroPanel.syncPermissions();
  joysticks.forEach((joy) => {
    joy?.setDisabled?.(!permitido);
  });
  $$('#vista-control .cmd').forEach((btn) => {
    btn.disabled = !permitido;
    btn.setAttribute('aria-disabled', String(!permitido));
  });
  const linkControl = document.querySelector('[data-vista="control"]');
  if (linkControl) {
    linkControl.hidden = sesionUsuario?.rol === 'INVITADO' && !reservaInvitadaActiva;
  }
}

export async function setReservaInvitada(activa) {
  const estabaActiva = reservaInvitadaActiva;
  reservaInvitadaActiva = Boolean(activa);
  if (estabaActiva && !reservaInvitadaActiva && sesionUsuario?.rol === 'INVITADO') {
    try { await commands.detener(); } catch { /* ignora si no hay comandos cargados */ }
    if (location.hash === '#control') {
      location.hash = '#administracion';
    }
  }
  sincronizarPermisosControl();
  navCtl.refresh();
}

export async function cargarCatalogo(vehicleId = activeVehicleId) {
  const [v, c] = await Promise.allSettled([
    vehicleApi.obtenerVehiculo(vehicleId),
    vehicleApi.listarComandos(vehicleId),
  ]);

  if (v.status === 'fulfilled' && typeof v.value?.nombre === 'string') {
    store.set({ vehiculo: { id_vehiculo: vehicleId, nombre: v.value.nombre } });
  }

  if (c.status === 'fulfilled' && Array.isArray(c.value)) {
    const comandos = {};
    c.value
      .filter((x) => x?.activo && Number.isInteger(x.id_comando))
      .forEach((x) => {
        comandos[String(x.nombre)] = {
          id_comando: x.id_comando,
          codigo: x.codigo,
          nombre: String(x.nombre),
        };
      });
    store.set({ comandos });
  } else if (c.status === 'rejected') {
    notificar(`No se pudo cargar el catálogo de comandos. ${mensajeUsuario(c.reason)}`, 'error');
  }
  sincronizarPermisosControl();
}

export async function seleccionarVehiculo(vehicleId) {
  const numericId = Number(vehicleId);
  if (!Number.isInteger(numericId) || numericId <= 0) return;

  activeVehicleId = numericId;
  store.set({ comandos: {}, vehiculo: { id_vehiculo: numericId, nombre: `Vehículo #${numericId}` } });
  wsHub.setVehicleId(numericId);

  await Promise.allSettled([
    cargarCatalogo(numericId),
    demo.cargar(numericId),
  ]);

  monitorCtl.setVehiculo();
}

const monitorCtl = new MonitorController();
wsHub.subscribe((e) => {
  if (e.tipo === 'status') store.set({ ws: e.estado });
  else if (e.tipo === 'codigo') {
    commands.onCodigo(e.codigo);
    demo.onCodigo();
  } else if (e.tipo === 'json') {
    demo.onEvento(e.data);
  }
});
wsHub.subscribe((e) => monitorCtl.onWs(e));

initMonitorView();

const adminCtl = initAdminView({
  getSession: () => sesionUsuario,
  getActiveVehicleId: () => activeVehicleId,
  onSeleccionarVehiculo: seleccionarVehiculo,
  onSetReservaInvitada: setReservaInvitada,
  onRecargarCatalogoYDemo: async () => {
    await Promise.allSettled([cargarCatalogo(activeVehicleId), demo.cargar(activeVehicleId)]);
  },
});

function actualizarBarraSesion() {
  const bar = document.getElementById('user-session-bar');
  const rolBadge = document.getElementById('session-rol-badge');
  const userName = document.getElementById('session-user-name');
  const labelConfig = document.getElementById('label-vista-config');

  if (!sesionUsuario) {
    if (bar) bar.hidden = true;
    store.set({ vehiculo: { nombre: 'Plataforma Excavadora IoT' }, comandos: {}, demos: [] });
    return;
  }

  if (bar) bar.hidden = false;
  if (rolBadge) rolBadge.textContent = sesionUsuario.rol;
  if (userName) userName.textContent = sesionUsuario.nombre;
  if (labelConfig) {
    labelConfig.textContent =
      sesionUsuario.rol === 'ADMINISTRADOR'
        ? 'Administración'
        : sesionUsuario.rol === 'USUARIO'
          ? 'Mis Demos'
          : 'Exhibición';
  }
}

async function iniciarEntornoAutenticado(sesion) {
  sesionUsuario = sesion;
  reservaInvitadaActiva = false;
  setAuthToken(sesion.access_token);
  actualizarBarraSesion();

  if (sesion.rol === 'USUARIO') {
    try {
      const mios = await vehicleApi.listarMisVehiculos(sesion.id_usuario);
      if (Array.isArray(mios) && mios.length > 0) {
        activeVehicleId = mios[0].id_vehiculo;
      }
    } catch { /* usa fallback */ }
    wsHub.start(activeVehicleId);
    await seleccionarVehiculo(activeVehicleId);
  } else if (sesion.rol === 'INVITADO') {
    location.hash = '#administracion';
    wsHub.start(activeVehicleId);
    sincronizarPermisosControl();
  } else {
    wsHub.start(activeVehicleId);
    await seleccionarVehiculo(activeVehicleId);
  }

  navCtl.refresh();
}

document.getElementById('form-login-gate')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = document.getElementById('gate-email')?.value?.trim() || '';
  const password = document.getElementById('gate-pass')?.value || '';
  try {
    const ses = await adminApi.login(email, password);
    limpiarFormularioLogin();
    notificar(`Bienvenido, ${ses.nombre} (${ses.rol})`, 'ok');
    await iniciarEntornoAutenticado(ses);
  } catch (err) {
    notificar(`No se pudo iniciar sesión. ${mensajeUsuario(err)}`, 'error');
  }
});

document.getElementById('btn-login-invitado')?.addEventListener('click', async () => {
  limpiarFormularioLogin();
  try {
    let ses = null;
    if (typeof adminApi.loginInvitado === 'function') {
      ses = await adminApi.loginInvitado();
    } else {
      ses = {
        id_usuario: 0,
        nombre: 'Invitado',
        rol: 'INVITADO',
        access_token: null,
      };
    }

    notificar(`Bienvenido, ${ses.nombre || 'Invitado'} (INVITADO)`, 'ok');
    await iniciarEntornoAutenticado(ses);
  } catch (err) {
    notificar(`No se pudo entrar como invitado. ${mensajeUsuario(err)}`, 'error');
  }
});

document.getElementById('btn-global-logout')?.addEventListener('click', async () => {
  if (reservaInvitadaActiva && sesionUsuario?.rol === 'INVITADO') {
    try { await commands.detener(); } catch { /* ignora */ }
  }
  sesionUsuario = null;
  reservaInvitadaActiva = false;
  setAuthToken(null);
  adminCtl.reset();
  monitorCtl.desactivar();
  sincronizarPermisosControl();
  actualizarBarraSesion();
  limpiarFormularioLogin();
  navCtl.refresh();
  notificar('Sesión cerrada', 'ok');
});

startHealthMonitor({
  onAws: (aws) => {
    const recuperada = aws === 'disponible' && store.get().aws !== 'disponible';
    store.set({ aws });
    if (recuperada && sesionUsuario && puedeUsarControl() && !Object.keys(store.get().comandos).length) {
      cargarCatalogo(activeVehicleId);
      demo.cargar(activeVehicleId);
    }
  },
  onRds: (rds) => store.set({ rds }),
});

sincronizarPermisosControl();