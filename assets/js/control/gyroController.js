import { GYRO_CONFIG } from '../sensors/gyroConfig.js';
import { OrientationEngine } from '../sensors/orientationEngine.js';
import { ShakeEngine } from '../sensors/shakeEngine.js';
import { SensorManager } from '../sensors/sensorManager.js';
import { vehicleApi } from '../services/vehicleApi.js';
import { store, notificar } from '../state/store.js';
import { mensajeUsuario } from '../utils/errors.js';

export class GyroController {
  constructor({ getVehicleId, canSendReal, onStateChange } = {}) {
    this.getVehicleId = getVehicleId;
    this.canSendReal = canSendReal || (() => false);
    this.onStateChange = onStateChange;

    this.cfg = { ...GYRO_CONFIG };
    this.orientationEngine = new OrientationEngine(this.cfg);
    this.shakeEngine = new ShakeEngine(this.cfg);

    this.sensoresActivos = false;
    this.habilitadoMantenido = false;
    this.armado = false;

    // Candados anti-bucle: solo envía cuando cambia el comando
    this.estadoActual = null;
    this.ultimoComandoEnviado = null;
    this.enviando = false;
    this.retornoStopTimer = null;
    this.RETORNO_STOP_MS = 2000;

    this.candidatoPendiente = null;
    this.candidatoDesdeMs = 0;
    this.sinDatosDesdeMs = null;
    this.ultimaLectura = {
      alpha: 0,
      beta: 0,
      gamma: 0,
      ax: 0,
      ay: 0,
      az: 0,
      screenAngle: 0,
    };

    this.sensorManager = new SensorManager(this.cfg, {
      onReading: (lectura) => this._procesarLectura(lectura, performance.now()),
      onError: (err) => this.disarmAndStop(mensajeUsuario(err)),
    });

    this.estadoUI = {
      sensoresActivos: false,
      armado: false,
      alpha: 0,
      beta: 0,
      gamma: 0,
      deltaBeta: 0,
      deltaGamma: 0,
      deltaAlpha: 0,
      comando: 'SIN COMANDO',
    };

    this._onVisibility = () => {
      if (document.hidden) {
        this.setHabilitadoMantenido(false);
        this.disarmAndStop('Pantalla oculta');
      }
    };
    document.addEventListener('visibilitychange', this._onVisibility);
  }

  _emit(patch = {}) {
    this.estadoUI = { ...this.estadoUI, ...patch };
    this.onStateChange?.(this.estadoUI);
  }

  _limpiarRetornoStop() {
  if (this.retornoStopTimer) {
    clearTimeout(this.retornoStopTimer);
    this.retornoStopTimer = null;
  }
}

  async toggleSensores() {
    if (this.sensoresActivos) {
      await this.stopSensores();
      return false;
    }
    return this.startSensores();
  }

  async startSensores() {
    try {
      await this.sensorManager.start();
      this.sensoresActivos = true;
      this.sinDatosDesdeMs = performance.now();
      this._emit({ sensoresActivos: true });
      return true;
    } catch (err) {
      this.sensoresActivos = false;
      this._emit({ sensoresActivos: false });
      notificar(mensajeUsuario(err), 'error');
      return false;
    }
  }

  async stopSensores() {
    this.setHabilitadoMantenido(false);
    this.sensorManager.stop();
    this._limpiarRetornoStop();
    this.sensoresActivos = false;
    this.shakeEngine.reset();
    await this.disarmAndStop('Sensores apagados');
    this._emit({ sensoresActivos: false, comando: 'APAGADO' });
  }

  calibrar() {
    this.orientationEngine.calibrar({
      alpha: this.ultimaLectura.alpha,
      beta: this.ultimaLectura.beta,
      gamma: this.ultimaLectura.gamma,
    });
    this.shakeEngine.reset();
    this._emit({
      deltaAlpha: 0,
      deltaBeta: 0,
      deltaGamma: 0,
    });
    notificar('Inclinación calibrada en 0°.', 'ok');
  }

  setHabilitadoMantenido(activo) {
    const mantener = Boolean(activo);
    this.habilitadoMantenido = mantener;

    if (!mantener) {
      if (this.armado) {
        this.disarmAndStop('Soltado');
      }
      return;
    }

    if (!this.canSendReal() || !this.orientationEngine.neutral) {
      this.armado = false;
      this._emit({ armado: false });
      return;
    }

    this.armado = true;
    this._emit({ armado: true });
  }

  simularLecturaLocal({ alpha = 0, beta = 0, gamma = 0, ay = 0, pulsoMs = this.cfg.PULSO_SIMULADO_MS }) {
    const nowMs = performance.now();
    this._procesarLectura(
      {
        nowMs,
        lastEventAtMs: nowMs,
        screenAngle: 0,
        orientation: { alpha, beta, gamma },
        accel: { x: 0, y: ay, z: 0 },
      },
      nowMs
    );

    if (pulsoMs > 0 && Math.abs(ay) >= this.cfg.SACUDIDA_UMBRAL_MS2) {
      setTimeout(() => {
        const t2 = performance.now();
        this._procesarLectura(
          {
            nowMs: t2,
            lastEventAtMs: t2,
            screenAngle: 0,
            orientation: { alpha, beta, gamma },
            accel: { x: 0, y: -ay, z: 0 },
          },
          t2
        );
      }, Math.min(this.cfg.SACUDIDA_VENTANA_MAX_MS, pulsoMs));
    }
  }

  async disarmAndStop(motivo = 'STOP') {
    this.armado = false;
    this._limpiarRetornoStop();
    this.candidatoPendiente = null;
    this._emit({ armado: false });
    await this._transicionarA('DETENER', motivo);
  }

  async triggerMecanismo(nombreComando) {
    if (!nombreComando || !this.canSendReal()) return;
    this._limpiarRetornoStop();

    // Permite enviar el comando del mecanismo si no está ya activo y enviado
    if (this.estadoActual !== nombreComando || this.ultimoComandoEnviado !== nombreComando) {
      this.estadoActual = nombreComando;
      this._emit({ comando: nombreComando });
      await this._postComando(nombreComando);
    }

    // Programa el regreso automático a DETENER (código 11) tras unos segundos
    this.retornoStopTimer = setTimeout(async () => {
      this.retornoStopTimer = null;
      if (!this.canSendReal()) return;
      // Fuerza transición a DETENER (11) aunque el estado previo haya sido el mecanismo
      this.ultimoComandoEnviado = null;
      await this._transicionarA('DETENER');
    }, this.RETORNO_STOP_MS);
  }

  _procesarLectura(lectura, nowMs) {
    this.ultimaLectura = {
      alpha: lectura.orientation.alpha,
      beta: lectura.orientation.beta,
      gamma: lectura.orientation.gamma,
      ax: lectura.accel.x,
      ay: lectura.accel.y,
      az: lectura.accel.z,
      screenAngle: lectura.screenAngle,
    };

    const neutral = this.orientationEngine.neutral;
    const dBeta = neutral ? this.ultimaLectura.beta - neutral.beta : this.ultimaLectura.beta;
    const dGamma = neutral ? this.ultimaLectura.gamma - neutral.gamma : this.ultimaLectura.gamma;
    const dAlpha = neutral ? this.ultimaLectura.alpha - neutral.alpha : this.ultimaLectura.alpha;

    this._emit({
      alpha: Number(this.ultimaLectura.alpha.toFixed(1)),
      beta: Number(this.ultimaLectura.beta.toFixed(1)),
      gamma: Number(this.ultimaLectura.gamma.toFixed(1)),
      deltaBeta: Number(dBeta.toFixed(1)),
      deltaGamma: Number(dGamma.toFixed(1)),
      deltaAlpha: Number(dAlpha.toFixed(1)),
    });

    if (nowMs - lectura.lastEventAtMs > this.cfg.STALE_EVENT_MS) {
      if (this.sinDatosDesdeMs === null) this.sinDatosDesdeMs = nowMs;
      if (nowMs - this.sinDatosDesdeMs >= this.cfg.PERDIDA_DATOS_MS) {
        this.disarmAndStop('Sin datos');
      }
      return;
    }
    this.sinDatosDesdeMs = null;

    const sacudida = this.shakeEngine.procesarAceleracionVertical(this.ultimaLectura.ay, nowMs);
    if (sacudida.detectado && sacudida.comando) {
      this._confirmarCandidato(sacudida.comando, nowMs, true);
      return;
    }
    if (sacudida.suspendeOrientacion) return;

    const orient = this.orientationEngine.evaluar({
      alpha: this.ultimaLectura.alpha,
      beta: this.ultimaLectura.beta,
      gamma: this.ultimaLectura.gamma,
      screenAngle: this.ultimaLectura.screenAngle,
    });

    if (!orient.calibrado || !orient.comando) return;

    this._confirmarCandidato(orient.comando, nowMs, orient.conflicto);
  }

  _confirmarCandidato(comando, nowMs, inmediato = false) {
    if (this.candidatoPendiente !== comando) {
      this.candidatoPendiente = comando;
      this.candidatoDesdeMs = nowMs;
    }

    const estableMs = nowMs - this.candidatoDesdeMs;
    if (inmediato || estableMs >= this.cfg.ESTABILIDAD_MS) {
      this._transicionarA(comando);
    }
  }

  async _transicionarA(nuevoEstado) {
    if (!nuevoEstado) return;
    // Si el comando no cambió y ya fue enviado, no se vuelve a enviar
    if (this.estadoActual === nuevoEstado && this.ultimoComandoEnviado === nuevoEstado) {
      return;
    }

    this.estadoActual = nuevoEstado;
    this._emit({ comando: nuevoEstado });

    if (this.armado && this.habilitadoMantenido && this.canSendReal()) {
      await this._postComando(nuevoEstado);
    }
  }

  async _postComando(nombreComando) {
    if (this.enviando || this.ultimoComandoEnviado === nombreComando) return;

    const idVehiculo = Number(this.getVehicleId?.());
    const cmdInfo = store.get()?.comandos?.[nombreComando];
    if (!Number.isInteger(idVehiculo) || idVehiculo <= 0) return;
    if (!cmdInfo || !Number.isInteger(cmdInfo.id_comando)) return;

    this.ultimoComandoEnviado = nombreComando;
    this.enviando = true;
    try {
      await vehicleApi.enviarMovimiento(idVehiculo, cmdInfo.id_comando);
    } catch {
      this.ultimoComandoEnviado = null;
      this.armado = false;
      this._emit({ armado: false, comando: 'DETENER' });
    } finally {
      this.enviando = false;
    }
  }

  destroy() {
    document.removeEventListener('visibilitychange', this._onVisibility);
    this.sensorManager.stop();
    this._limpiarRetornoStop();
  }
}