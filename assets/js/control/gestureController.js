import { CV_CONFIG } from '../cv/cvConfig.js';
import { CameraManager } from '../cv/camera.js';
import { HandTracker } from '../cv/handTracker.js';
import { GestureEngine } from '../cv/gestureEngine.js';
import { vehicleApi } from '../services/vehicleApi.js';
import { store, notificar } from '../state/store.js';
import { mensajeUsuario } from '../utils/errors.js';

export class GestureController {
  constructor({ videoEl, canvasEl, getVehicleId, canSendReal, onStateChange } = {}) {
    this.videoEl = videoEl;
    this.canvasEl = canvasEl;
    this.getVehicleId = getVehicleId;
    this.canSendReal = canSendReal || (() => false);
    this.onStateChange = onStateChange;

    this.cfg = { ...CV_CONFIG };
    this.camera = new CameraManager(videoEl, canvasEl);
    this.tracker = new HandTracker(this.cfg);
    this.engine = new GestureEngine(this.cfg);

    this.running = false;
    this.armed = true;
    this.rafId = null;
    this.lastInferenceAt = 0;

    // Máquina de un solo estado + candados anti-bucle
    this.estadoActual = null;
    this.ultimoComandoEnviado = null;
    this.enviandoComando = false;

    this.candidatoPendiente = null;
    this.candidatoDesdeMs = 0;
    this.perdidaDesdeMs = null;
    this.ultimaManoIzq = null;

    this.estadoUI = {
      camaraAbierta: false,
      armado: false,
      lateralidadDetectada: 'Ninguna',
      gestoEstado: 'Inactivo',
      comandoSolicitado: '—',
      aceptacionHttp: 'Sin envío (local)',
      ultimoEvento: '—',
      scoreHeuristico: 0,
    };

    this._onVisibilityChange = () => {
      if (document.hidden && this.running) {
        this.disarmAndStop('Pestaña oculta');
      }
    };
    document.addEventListener('visibilitychange', this._onVisibilityChange);
  }

  _emit(patch = {}) {
    this.estadoUI = { ...this.estadoUI, ...patch };
    this.onStateChange?.(this.estadoUI);
  }

  setArmado(valor) {
    const nuevo = Boolean(valor);
    if (nuevo && !this.canSendReal()) {
      this.armed = false;
      this._emit({ armado: false, aceptacionHttp: 'Bloqueado (sin permiso o canal no listo)' });
      return false;
    }
    this.armed = nuevo;
    this._emit({
      armado: this.armed,
      aceptacionHttp: this.armed ? 'Listo para POST /vehiculos/estado' : 'Desarmado (simulación local)',
    });
    if (!this.armed) {
      this._transicionarA('DETENER', 'Desarmado');
    }
    return this.armed;
  }

  calibrarCentro() {
    if (!this.ultimaManoIzq) {
      notificar('Muestra la mano izquierda frente a la cámara para calibrar el centro.', 'warn');
      return false;
    }
    const ok = this.engine.calibrarDesdeLandmarks(this.ultimaManoIzq);
    if (ok) {
      notificar('Centro de inclinación calibrado.', 'ok');
    }
    return ok;
  }

  async toggleCamera() {
    if (this.running) {
      await this.stopCamera('Cámara cerrada');
      return false;
    }
    return this.startCamera();
  }

  async startCamera() {
    if (this.running) return true;
    try {
      this.engine.resetEstado();
      this.estadoActual = null;
      this.ultimoComandoEnviado = null;
      this.candidatoPendiente = null;
      this.perdidaDesdeMs = null;

      this._emit({ gestoEstado: 'Inicializando cámara y modelo…' });
      await this.camera.open();
      await this.tracker.init();

      this.running = true;
      this.armed = Boolean(this.canSendReal());

      this._emit({
        camaraAbierta: true,
        armado: this.armed,
        gestoEstado: 'Esperando gesto',
      });
      this._loop(performance.now());
      return true;
    } catch (err) {
      this.camera.close();
      this.running = false;
      this._emit({
        camaraAbierta: false,
        gestoEstado: 'Error de cámara',
        aceptacionHttp: mensajeUsuario(err),
      });
      notificar(mensajeUsuario(err), 'error');
      return false;
    }
  }

  async stopCamera(motivo = 'Cámara cerrada') {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    await this.disarmAndStop(motivo);
    this.camera.close();
    this.ultimaManoIzq = null;
    this._emit({
      camaraAbierta: false,
      lateralidadDetectada: 'Ninguna',
      gestoEstado: motivo,
    });
  }

  async disarmAndStop(motivo = 'Seguridad') {
    this.armed = false;
    this.candidatoPendiente = null;
    this.perdidaDesdeMs = null;
    this._emit({ armado: false });
    await this._transicionarA('DETENER', motivo);
  }

  async _transicionarA(nuevoEstado, motivo = '') {
    if (!nuevoEstado) return;

    // Si ya estamos en ese estado y ya se envió (o no aplica), no repetir
    if (this.estadoActual === nuevoEstado && this.ultimoComandoEnviado === nuevoEstado) {
      return;
    }

    this.estadoActual = nuevoEstado;
    this._emit({
      gestoEstado: motivo ? `${nuevoEstado} (${motivo})` : nuevoEstado,
      comandoSolicitado: nuevoEstado,
    });

    if (this.armed && this.canSendReal()) {
      await this._postComando(nuevoEstado, motivo);
    } else {
      this._emit({
        aceptacionHttp: `Simulación local: ${nuevoEstado}`,
      });
    }
  }

  async _postComando(nombreComando, motivo = '') {
    if (this.enviandoComando) return;
    if (this.ultimoComandoEnviado === nombreComando) return;

    const idVehiculo = Number(this.getVehicleId?.());
    const catalogo = store.get()?.comandos || {};
    const cmdInfo = catalogo[nombreComando];

    if (!Number.isInteger(idVehiculo) || idVehiculo <= 0) {
      this._emit({ aceptacionHttp: 'Error: id_vehiculo inválido' });
      return;
    }
    if (!cmdInfo || !Number.isInteger(cmdInfo.id_comando)) {
      this._emit({ aceptacionHttp: `Sin id_comando en catálogo para ${nombreComando}` });
      return;
    }

    // Marcamos antes de la petición para bloquear llamadas concurrentes del siguiente frame
    this.ultimoComandoEnviado = nombreComando;
    this.enviandoComando = true;

    try {
      await vehicleApi.enviarMovimiento(idVehiculo, cmdInfo.id_comando);
      const hora = new Date().toLocaleTimeString();
      this._emit({
        aceptacionHttp: `HTTP 200/202 · ${nombreComando} (${cmdInfo.id_comando}) @ ${hora}`,
        ultimoEvento: `${nombreComando}${motivo ? ` · ${motivo}` : ''} (${hora})`,
      });
    } catch (err) {
      // Permitimos reintentar solo si cambia el estado o se re-arma
      this.ultimoComandoEnviado = null;
      const msg = mensajeUsuario(err);
      this._emit({ aceptacionHttp: `Error envío: ${msg}` });
      if (this.armed) {
        this.armed = false;
        this._emit({ armado: false });
      }
    } finally {
      this.enviandoComando = false;
    }
  }

  _loop(nowMs) {
    if (!this.running) return;
    this.rafId = requestAnimationFrame((t) => this._loop(t));

    if (this.enviandoComando) return;

    if (this.cfg.MAX_INFERENCE_FPS > 0) {
      const minIntervalo = 1000 / this.cfg.MAX_INFERENCE_FPS;
      if (nowMs - this.lastInferenceAt < minIntervalo) return;
      this.lastInferenceAt = nowMs;
    }

    this.camera.syncCanvasSize();
    const { nuevoFrame, izquierda, derecha, manos } = this.tracker.detectFrame(this.videoEl, nowMs);
    if (!nuevoFrame) return;

    this.tracker.drawLandmarks(this.canvasEl, manos, true);
    this.ultimaManoIzq = izquierda || null;

    const etiquetas = manos.map((m) => m.lateralidad).filter(Boolean);
    const lateralidadDetectada = etiquetas.length ? etiquetas.join(' + ') : 'Ninguna';

    const evaluacion = this.engine.evaluar({ izquierda, derecha });

    if (evaluacion.ambiguo || !evaluacion.comando) {
      this.candidatoPendiente = null;
      if (this.perdidaDesdeMs === null) this.perdidaDesdeMs = nowMs;

      const transcurridoPerdida = nowMs - this.perdidaDesdeMs;
      if (transcurridoPerdida >= this.cfg.PERDIDA_STOP_MS) {
        this._emit({
          lateralidadDetectada,
          scoreHeuristico: evaluacion.scoreHeuristico || 0,
        });
        this._transicionarA('DETENER', 'Pérdida/ambigüedad');
      } else {
        this._emit({
          lateralidadDetectada,
          gestoEstado: `Pérdida/ambigüedad (${Math.round(transcurridoPerdida)} / ${this.cfg.PERDIDA_STOP_MS} ms)`,
          scoreHeuristico: evaluacion.scoreHeuristico || 0,
        });
      }
      return;
    }

    this.perdidaDesdeMs = null;

    if (this.candidatoPendiente !== evaluacion.comando) {
      this.candidatoPendiente = evaluacion.comando;
      this.candidatoDesdeMs = nowMs;
    }

    const estableMs = nowMs - this.candidatoDesdeMs;
    const esPrioridadInmediata = evaluacion.comando === 'DETENER' && evaluacion.motivo.includes('Puño');

    if (esPrioridadInmediata || estableMs >= this.cfg.ESTABILIDAD_GESTOS_MS) {
      this._emit({
        lateralidadDetectada,
        scoreHeuristico: evaluacion.scoreHeuristico,
      });
      this._transicionarA(evaluacion.comando, evaluacion.motivo);
    } else {
      this._emit({
        lateralidadDetectada,
        gestoEstado: `Evaluando ${evaluacion.comando} (${Math.round(estableMs)} / ${this.cfg.ESTABILIDAD_GESTOS_MS} ms)`,
        scoreHeuristico: evaluacion.scoreHeuristico,
      });
    }
  }

  onWsEvent(evento) {
    if (!evento || typeof evento !== 'object') return;
    const hora = new Date().toLocaleTimeString();
    if (evento.tipo === 'codigo') {
      this._emit({ ultimoEvento: `WSS código ${evento.codigo} @ ${hora}` });
    } else if (evento.tipo === 'json') {
      const cmd = evento.data?.comando || evento.data?.codigo || 'evento';
      this._emit({ ultimoEvento: `WSS ${cmd} @ ${hora}` });
    }
  }

  destroy() {
    document.removeEventListener('visibilitychange', this._onVisibilityChange);
    this.running = false;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.camera.close();
    this.tracker.dispose();
  }
}