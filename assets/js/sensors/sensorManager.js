import { GYRO_CONFIG } from './gyroConfig.js';
import { normalizarAngulo360 } from './orientationEngine.js';

const GRAVEDAD_MS2 = 9.80665;

export class SensorManager {
  constructor(cfg = GYRO_CONFIG, { onReading, onError } = {}) {
    this.cfg = cfg;
    this.onReading = onReading;
    this.onError = onError;

    this.active = false;
    this.lastEventAtMs = 0;

    // Hasta recibir la primera lectura real de orientación no se emite nada,
    // para no calibrar el neutro con valores iniciales en 0.
    this.hasOrientation = false;

    this.orientation = { alpha: 0, beta: 0, gamma: 0 };
    this.accelWorld = { x: 0, y: 0, z: 0 }; // y = componente vertical estimada (m/s²)
    this.gravityEst = { x: 0, y: 0, z: GRAVEDAD_MS2 };

    this._handleOrientation = this._handleOrientation.bind(this);
    this._handleMotion = this._handleMotion.bind(this);
  }

  hasOrientationSupport() {
    return typeof window !== 'undefined' && 'DeviceOrientationEvent' in window;
  }

  hasMotionSupport() {
    return typeof window !== 'undefined' && 'DeviceMotionEvent' in window;
  }

  getScreenAngle() {
    if (typeof screen !== 'undefined' && screen.orientation && typeof screen.orientation.angle === 'number') {
      return screen.orientation.angle;
    }
    if (typeof window !== 'undefined' && typeof window.orientation === 'number') {
      return window.orientation;
    }
    return 0;
  }

  async requestPermissionsIfNeeded() {
    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      throw new Error('Los sensores requieren contexto seguro (HTTPS o localhost).');
    }

    const pedir = async (Ctor, nombre) => {
      if (Ctor && typeof Ctor.requestPermission === 'function') {
        const res = await Ctor.requestPermission();
        if (res !== 'granted') {
          throw new Error(`Permiso de ${nombre} denegado (${res}).`);
        }
      }
    };

    await pedir(window.DeviceOrientationEvent, 'orientación');
    await pedir(window.DeviceMotionEvent, 'movimiento');
  }

  async start() {
    if (this.active) return true;
    await this.requestPermissionsIfNeeded();

    if (!this.hasOrientationSupport() && !this.hasMotionSupport()) {
      throw new Error('Este dispositivo/navegador no expone sensores de orientación o movimiento.');
    }

    this.active = true;
    this.hasOrientation = false;
    this.lastEventAtMs = performance.now();

    if (this.hasOrientationSupport()) {
      window.addEventListener('deviceorientation', this._handleOrientation, { passive: true });
    }
    if (this.hasMotionSupport()) {
      window.addEventListener('devicemotion', this._handleMotion, { passive: true });
    }
    return true;
  }

  stop() {
    this.active = false;
    this.hasOrientation = false;
    window.removeEventListener('deviceorientation', this._handleOrientation);
    window.removeEventListener('devicemotion', this._handleMotion);
  }

  _handleOrientation(ev) {
    if (!this.active) return;
    if (ev.alpha === null && ev.beta === null && ev.gamma === null) return;

    const nowMs = performance.now();
    this.lastEventAtMs = nowMs;

    const f = this.cfg.ALPHA_FILTRO_ORIENTACION;
    const alphaNorm = normalizarAngulo360(ev.alpha ?? this.orientation.alpha);
    const betaRaw = typeof ev.beta === 'number' ? ev.beta : this.orientation.beta;
    const gammaRaw = typeof ev.gamma === 'number' ? ev.gamma : this.orientation.gamma;

    if (!this.hasOrientation) {
      // Primera muestra real: siembra el filtro para evitar arrastrar desde 0
      this.orientation = { alpha: alphaNorm, beta: betaRaw, gamma: gammaRaw };
      this.hasOrientation = true;
    } else {
      this.orientation = {
        alpha: alphaNorm,
        beta: this.orientation.beta + (betaRaw - this.orientation.beta) * f,
        gamma: this.orientation.gamma + (gammaRaw - this.orientation.gamma) * f,
      };
    }

    this._emit(nowMs);
  }

  _handleMotion(ev) {
    if (!this.active) return;
    const nowMs = performance.now();
    this.lastEventAtMs = nowMs;

    let ax = 0;
    let ay = 0;
    let az = 0;

    if (ev.acceleration && (ev.acceleration.x !== null || ev.acceleration.y !== null || ev.acceleration.z !== null)) {
      ax = Number(ev.acceleration.x ?? 0);
      ay = Number(ev.acceleration.y ?? 0);
      az = Number(ev.acceleration.z ?? 0);
    } else if (ev.accelerationIncludingGravity) {
      const gxRaw = Number(ev.accelerationIncludingGravity.x ?? 0);
      const gyRaw = Number(ev.accelerationIncludingGravity.y ?? 0);
      const gzRaw = Number(ev.accelerationIncludingGravity.z ?? GRAVEDAD_MS2);

      // Estimación de gravedad con filtro paso bajo y aceleración lineal restante
      const k = 0.85;
      this.gravityEst.x = k * this.gravityEst.x + (1 - k) * gxRaw;
      this.gravityEst.y = k * this.gravityEst.y + (1 - k) * gyRaw;
      this.gravityEst.z = k * this.gravityEst.z + (1 - k) * gzRaw;

      ax = gxRaw - this.gravityEst.x;
      ay = gyRaw - this.gravityEst.y;
      az = gzRaw - this.gravityEst.z;
    }

    // Proyección vertical aproximada usando inclinación beta/gamma
    const betaRad = (this.orientation.beta * Math.PI) / 180;
    const gammaRad = (this.orientation.gamma * Math.PI) / 180;
    const vertical =
      ax * Math.sin(gammaRad) +
      ay * Math.sin(betaRad) +
      az * Math.cos(betaRad) * Math.cos(gammaRad);

    const fa = this.cfg.ALPHA_FILTRO_ACELERACION;
    this.accelWorld = {
      x: this.accelWorld.x + (ax - this.accelWorld.x) * fa,
      y: this.accelWorld.y + (vertical - this.accelWorld.y) * fa,
      z: this.accelWorld.z + (az - this.accelWorld.z) * fa,
    };

    this._emit(nowMs);
  }

  _emit(nowMs) {
    // Sin orientación real todavía: no emitir (evita calibrar con ceros)
    if (!this.hasOrientation) return;

    this.onReading?.({
      nowMs,
      lastEventAtMs: this.lastEventAtMs,
      screenAngle: this.getScreenAngle(),
      orientation: { ...this.orientation },
      accel: { ...this.accelWorld },
    });
  }
}
