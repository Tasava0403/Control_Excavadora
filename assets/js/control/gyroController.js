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

    this.historialEstados = []; // [{ comando, atMs }]
    this.ultimoEnvioAtMs = 0;

    this.cfg = { ...GYRO_CONFIG };
    this.orientationEngine = new OrientationEngine(this.cfg);
    this.shakeEngine = new ShakeEngine(this.cfg);

    this.sensoresActivos = false;
    this.autoEnvioActivo = true;
    this.calibradoInicial = false;

    // Candados anti-bucle: solo envía cuando cambia el comando
    this.estadoActual = null;
    this.ultimoComandoEnviado = null;
    this.enviando = false;

    this.candidatoPendiente = null;
    this.candidatoDesdeMs = 0;
    this.sinDatosDesdeMs = null;

    this.retornoStopTimer = null;
    this.RETORNO_STOP_MS = 2500;

    this._ultimoAnguloReposo = null;
    this._quietoDesdeMs = performance.now();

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

  _registrarEstadoEnHistorial(comando, nowMs) {
    const ventana = this.cfg.VENTANA_HISTORIAL_MS || 650;
    this.historialEstados.push({ comando, atMs: nowMs });
    this.historialEstados = this.historialEstados.filter((item) => nowMs - item.atMs <= ventana);

    if (this.historialEstados.length < 3) return false;

    const coincidencias = this.historialEstados.filter((item) => item.comando === comando).length;
    return coincidencias / this.historialEstados.length >= 0.75;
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
      this.autoEnvioActivo = true;
      this.calibradoInicial = false;
      this.estadoActual = null;
      this.ultimoComandoEnviado = null;
      this.candidatoPendiente = null;
      this.historialEstados = [];
      this.sinDatosDesdeMs = performance.now();
      this._quietoDesdeMs = performance.now();
      this._ultimoAnguloReposo = null;
      this._emit({ sensoresActivos: true, comando: 'LISTO' });
      return true;
    } catch (err) {
      this.sensoresActivos = false;
      this._emit({ sensoresActivos: false, comando: 'APAGADO' });
      notificar(mensajeUsuario(err), 'error');
      return false;
    }
  }

  async stopSensores() {
    this._limpiarRetornoStop();
    this.autoEnvioActivo = false;
    this.sensorManager.stop();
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
    this.calibradoInicial = true;
    this.historialEstados = [];
    this._ultimoAnguloReposo = {
      beta: this.ultimaLectura.beta,
      gamma: this.ultimaLectura.gamma,
    };
    this._quietoDesdeMs = performance.now();
    this._emit({
      deltaAlpha: 0,
      deltaBeta: 0,
      deltaGamma: 0,
    });
    notificar('Centro calibrado en 0°.', 'ok');
  }

  async disarmAndStop(motivo = 'STOP') {
    this._limpiarRetornoStop();
    this.candidatoPendiente = null;
    await this._transicionarA('DETENER', { forzarEnvioSiPuede: true, ignorarCooldown: true });
  }

  async triggerMecanismo(nombreComando) {
    if (!nombreComando) return;
    this._limpiarRetornoStop();

    if (!this.canSendReal()) {
      notificar('Sin permiso para enviar comando.', 'warn');
      return;
    }

    this.estadoActual = nombreComando;
    this.ultimoComandoEnviado = null;
    this._emit({ comando: nombreComando });
    await this._postComando(nombreComando);

    this.retornoStopTimer = setTimeout(async () => {
      this.retornoStopTimer = null;
      if (!this.canSendReal()) return;
      this.ultimoComandoEnviado = null;
      await this._transicionarA('DETENER', { forzarEnvioSiPuede: true, ignorarCooldown: true });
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

    if (!this.calibradoInicial) {
      this.orientationEngine.calibrar({
        alpha: this.ultimaLectura.alpha,
        beta: this.ultimaLectura.beta,
        gamma: this.ultimaLectura.gamma,
      });
      this.calibradoInicial = true;
      this._ultimoAnguloReposo = {
        beta: this.ultimaLectura.beta,
        gamma: this.ultimaLectura.gamma,
      };
      this._quietoDesdeMs = nowMs;
    }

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

    const curBeta = this.ultimaLectura.beta;
    const curGamma = this.ultimaLectura.gamma;
    if (!this._ultimoAnguloReposo) {
      this._ultimoAnguloReposo = { beta: curBeta, gamma: curGamma };
      this._quietoDesdeMs = nowMs;
    } else {
      const movBeta = Math.abs(curBeta - this._ultimoAnguloReposo.beta);
      const movGamma = Math.abs(curGamma - this._ultimoAnguloReposo.gamma);
      if (movBeta > this.cfg.QUIETO_DELTA_TOL_DEG || movGamma > this.cfg.QUIETO_DELTA_TOL_DEG) {
        this._ultimoAnguloReposo = { beta: curBeta, gamma: curGamma };
        this._quietoDesdeMs = nowMs;
      } else if (
        this.sensoresActivos &&
        nowMs - this._quietoDesdeMs >= this.cfg.QUIETO_REPOSO_MS &&
        this.estadoActual !== 'DETENER'
      ) {
        this._transicionarA('DETENER');
        return;
      }
    }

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
      comandoPrevio: this.estadoActual,
    });

    if (!orient.calibrado || !orient.comando) return;

    this._confirmarCandidato(orient.comando, nowMs, orient.conflicto);
  }

  _confirmarCandidato(comando, nowMs, inmediato = false) {
    if (comando === this.estadoActual) {
      this.candidatoPendiente = null;
      this.candidatoDesdeMs = 0;
      return;
    }

    if (this.candidatoPendiente !== comando) {
      this.candidatoPendiente = comando;
      this.candidatoDesdeMs = nowMs;
    }

    const estableMs = nowMs - this.candidatoDesdeMs;
    const consensoOk = inmediato || this._registrarEstadoEnHistorial(comando, nowMs);

    if (inmediato || (estableMs >= this.cfg.ESTABILIDAD_MS && consensoOk)) {
      this.candidatoPendiente = null;
      this.candidatoDesdeMs = 0;
      this._transicionarA(comando);
    }
  }

  async _transicionarA(nuevoEstado, { forzarEnvioSiPuede = false, ignorarCooldown = false } = {}) {
    if (!nuevoEstado) return;
    if (this.estadoActual === nuevoEstado && this.ultimoComandoEnviado === nuevoEstado) {
      return;
    }

    const nowMs = performance.now();
    const cooldown = this.cfg.COOLDOWN_ENVIO_MS || 700;
    if (!ignorarCooldown && nowMs - this.ultimoEnvioAtMs < cooldown) {
      return;
    }

    this.estadoActual = nuevoEstado;
    this.historialEstados = [{ comando: nuevoEstado, atMs: nowMs }];
    this._emit({ comando: nuevoEstado });

    if (this.sensoresActivos && this.canSendReal()) {
      await this._postComando(nuevoEstado);
    } else if (forzarEnvioSiPuede && this.canSendReal()) {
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
    this.ultimoEnvioAtMs = performance.now();
    this.enviando = true;
    try {
      await vehicleApi.enviarMovimiento(idVehiculo, cmdInfo.id_comando);
    } catch {
      this.ultimoComandoEnviado = null;
      this._emit({ comando: 'DETENER' });
    } finally {
      this.enviando = false;
    }
  }

  destroy() {
    this._limpiarRetornoStop();
    document.removeEventListener('visibilitychange', this._onVisibility);
    this.sensorManager.stop();
  }
}