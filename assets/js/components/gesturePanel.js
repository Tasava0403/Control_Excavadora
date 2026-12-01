import { GestureController } from '../control/gestureController.js';
import { $ } from '../utils/dom.js';

export function initGesturePanel({ getVehicleId, canSendReal } = {}) {
  const toggleBtn = $('#btn-gestos-toggle');
  const panel = $('#gestos-panel');
  const videoEl = $('#gestos-video');
  const canvasEl = $('#gestos-canvas');
  const btnCal = $('#btn-gestos-calibrar');
  const btnCerrar = $('#btn-gestos-cerrar');
  const btnStop = $('#btn-gestos-stop');
  const elComando = $('#g-comando-texto');

  const abrirPantallaCompleta = async () => {
    try {
      if (panel?.requestFullscreen && !document.fullscreenElement) {
        await panel.requestFullscreen();
      }
    } catch {
      /* si el navegador bloquea fullscreen sin gesto directo, el modo fixed cubre toda la pantalla */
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

  const controller = new GestureController({
    videoEl,
    canvasEl,
    getVehicleId,
    canSendReal,
    onStateChange: (st) => {
      if (!elComando) return;
      const cmd = st.comandoSolicitado;
      if (!st.camaraAbierta) {
        elComando.textContent = 'Cámara apagada';
      } else if (cmd && cmd !== '—') {
        elComando.textContent = cmd;
      } else {
        elComando.textContent = 'Sin gesto';
      }
    },
  });

  const cerrarPanel = async () => {
    if (!panel || panel.hidden) return;
    panel.hidden = true;
    panel.classList.remove('is-fullscreen-overlay');
    toggleBtn?.setAttribute('aria-expanded', 'false');
    if (controller.running) {
      await controller.stopCamera('Panel cerrado');
    }
    await salirPantallaCompleta();
  };

  toggleBtn?.addEventListener('click', async () => {
    if (!panel) return;
    panel.hidden = false;
    panel.classList.add('is-fullscreen-overlay');
    toggleBtn.setAttribute('aria-expanded', 'true');
    await abrirPantallaCompleta();
    if (!controller.running) {
      await controller.startCamera();
    }
  });

  btnCerrar?.addEventListener('click', cerrarPanel);
  btnCal?.addEventListener('click', () => controller.calibrarCentro());
  btnStop?.addEventListener('click', () => controller.disarmAndStop('Botón DETENER'));

  return {
    controller,
    onWsEvent: (ev) => controller.onWsEvent(ev),
    syncPermissions: () => {
      controller.setArmado(Boolean(canSendReal?.()));
    },
    destroy: () => {
      salirPantallaCompleta();
      controller.destroy();
    },
  };
}