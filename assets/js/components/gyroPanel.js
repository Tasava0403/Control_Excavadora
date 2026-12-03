import { GyroController } from '../control/gyroController.js';
import { $ } from '../utils/dom.js';

export function initGyroPanel({ getVehicleId, canSendReal } = {}) {
  const toggleBtn = $('#btn-giro-toggle');
  const panel = $('#giro-panel');
  const btnSensores = $('#btn-giro-sensores');
  const btnCalibrar = $('#btn-giro-calibrar');
  const btnStop = $('#btn-giro-stop');
  const btnCerrar = $('#btn-giro-cerrar');
  const phoneBox = $('#giro-phone-model');
  const elCmd = $('#g-orient-cmd');

  const abrirPantallaCompleta = async () => {
    try {
      if (panel?.requestFullscreen && !document.fullscreenElement) {
        await panel.requestFullscreen();
      }
    } catch {
      /* el modo fixed cubre toda la pantalla si el navegador restringe fullscreen */
    }
  };

  const salirPantallaCompleta = async () => {
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      /* ignora */
    }
  };

  // Bloquea la pantalla en vertical para que los ejes beta/gamma no cambien de referencia
  const bloquearVertical = async () => {
    try {
      await screen.orientation?.lock?.('portrait');
    } catch {
      /* no soportado o requiere pantalla completa */
    }
  };

  const desbloquearOrientacion = () => {
    try {
      screen.orientation?.unlock?.();
    } catch {
      /* ignora */
    }
  };

  const controller = new GyroController({
    getVehicleId,
    canSendReal,
    onStateChange: (st) => {
      if ($('#g-beta')) $('#g-beta').textContent = `${st.deltaBeta}°`;
      if ($('#g-gamma')) $('#g-gamma').textContent = `${st.deltaGamma}°`;
      if (elCmd) elCmd.textContent = st.comando || 'SIN COMANDO';

      if (btnSensores) {
        btnSensores.textContent = st.sensoresActivos ? 'Apagar sensores' : 'Encender sensores';
      }

      if (phoneBox) {
        const rotX = Math.max(-35, Math.min(35, -st.deltaBeta * 0.6));
        const rotY = Math.max(-35, Math.min(35, st.deltaGamma * 0.7));
        phoneBox.style.transform = `rotateX(${rotX}deg) rotateY(${rotY}deg)`;
      }
    },
  });

  const cerrarPanel = async () => {
    if (!panel || panel.hidden) return;
    panel.hidden = true;
    panel.classList.remove('is-fullscreen-overlay');
    toggleBtn?.setAttribute('aria-expanded', 'false');
    if (controller.sensoresActivos) {
      await controller.stopSensores();
    }
    desbloquearOrientacion();
    await salirPantallaCompleta();
  };

  toggleBtn?.addEventListener('click', async () => {
    if (!panel) return;
    panel.hidden = false;
    panel.classList.add('is-fullscreen-overlay');
    toggleBtn.setAttribute('aria-expanded', 'true');
    await abrirPantallaCompleta();
    await bloquearVertical();
    if (!controller.sensoresActivos) {
      await controller.startSensores();
    }
  });

  btnCerrar?.addEventListener('click', cerrarPanel);
  btnSensores?.addEventListener('click', () => controller.toggleSensores());
  btnCalibrar?.addEventListener('click', () => controller.calibrar());
  btnStop?.addEventListener('click', () => controller.disarmAndStop('Botón DETENER'));

  panel?.querySelectorAll('[data-mec-cmd]')?.forEach((btn) => {
    btn.addEventListener('click', () => controller.triggerMecanismo(btn.dataset.mecCmd));
  });

  return {
    controller,
    // main.js llama a este método en cada evento del WebSocket
    onWsEvent: () => {},
    syncPermissions: () => {
      if (!canSendReal?.()) controller.disarmAndStop('Sin permiso');
    },
    destroy: () => {
      desbloquearOrientacion();
      salirPantallaCompleta();
      controller.destroy();
    },
  };
}
