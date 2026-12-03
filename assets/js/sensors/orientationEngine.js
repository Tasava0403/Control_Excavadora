import { GYRO_CONFIG } from './gyroConfig.js';

export function normalizarAngulo360(deg) {
  if (typeof deg !== 'number' || Number.isNaN(deg)) return null;
  return ((deg % 360) + 360) % 360;
}

/**
 * Diferencia circular con signo en [-180, 180], evitando el salto 359° <-> 0°.
 */
export function diferenciaCircularDeg(actual, referencia) {
  if (
    typeof actual !== 'number' || Number.isNaN(actual) ||
    typeof referencia !== 'number' || Number.isNaN(referencia)
  ) {
    return 0;
  }
  const a = normalizarAngulo360(actual);
  const r = normalizarAngulo360(referencia);
  let diff = a - r;
  if (diff > 180) diff -= 360;
  if (diff < -180) diff += 360;
  return diff;
}

export function ajustarPorOrientacionPantalla(orientacion, angleDeg = 0) {
  const rot = Number(orientacion || 0);
  if (rot === 90) return angleDeg - 90;
  if (rot === 270 || rot === -90) return angleDeg + 90;
  if (rot === 180) return -angleDeg;
  return angleDeg;
}

export class OrientationEngine {
  constructor(cfg = GYRO_CONFIG) {
    this.cfg = cfg;
    this.neutral = null;
    this.estadoBeta = 'NEUTRO';
    this.estadoGamma = 'NEUTRO';
    this.estadoAlpha = 'NEUTRO';
  }

  calibrar({ alpha = 0, beta = 0, gamma = 0 }) {
    this.neutral = {
      alpha: normalizarAngulo360(alpha ?? 0),
      beta: Number(beta ?? 0),
      gamma: Number(gamma ?? 0),
    };
    this.resetEjes();
    return this.neutral;
  }

  resetEjes() {
    this.estadoBeta = 'NEUTRO';
    this.estadoGamma = 'NEUTRO';
    this.estadoAlpha = 'NEUTRO';
  }

  limpiarCalibracion() {
    this.neutral = null;
    this.resetEjes();
  }

  _evaluarEje(delta, previo, zonaMuerta, posCmd, negCmd) {
    const hist = this.cfg.HISTERESIS_DEG;
    const uPos = previo === posCmd ? Math.max(1, zonaMuerta - hist) : zonaMuerta + hist;
    const uNeg = previo === negCmd ? Math.max(1, zonaMuerta - hist) : zonaMuerta + hist;

    if (delta >= uPos) return posCmd;
    if (delta <= -uNeg) return negCmd;
    if (Math.abs(delta) < Math.max(1, zonaMuerta - hist)) return 'NEUTRO';
    return previo;
  }

  /**
   * Calcula deltas relativos al estado neutral y determina comando único o conflicto.
   */
  evaluar({ alpha, beta, gamma, screenAngle = 0 }) {
    if (!this.neutral) {
      return {
        calibrado: false,
        comando: null,
        conflicto: false,
        deltas: { alpha: 0, beta: 0, gamma: 0 },
        motivo: 'Sin calibrar neutral',
      };
    }

    if (
      typeof beta !== 'number' || Number.isNaN(beta) ||
      typeof gamma !== 'number' || Number.isNaN(gamma)
    ) {
      return {
        calibrado: true,
        comando: null,
        conflicto: false,
        deltas: { alpha: 0, beta: 0, gamma: 0 },
        motivo: 'Datos de orientación incompletos',
      };
    }

    const gammaAjustado = ajustarPorOrientacionPantalla(screenAngle, gamma);
    const betaAjustado = ajustarPorOrientacionPantalla(screenAngle, beta);

    const dAlpha = diferenciaCircularDeg(alpha ?? this.neutral.alpha, this.neutral.alpha);
    const dBeta = betaAjustado - this.neutral.beta;
    const dGamma = gammaAjustado - this.neutral.gamma;

    this.estadoBeta = this._evaluarEje(
      dBeta,
      this.estadoBeta,
      this.cfg.ZONA_MUERTA_CABINA_DEG,
      'AVANZAR',
      'RETROCEDER'
    );

    this.estadoGamma = this._evaluarEje(
      dGamma,
      this.estadoGamma,
      this.cfg.ZONA_MUERTA_ORUGAS_DEG,
      'GIRAR_DERECHA',
      'GIRAR_IZQUIERDA'
    );

    this.estadoAlpha = this._evaluarEje(
      dAlpha,
      this.estadoAlpha,
      this.cfg.ZONA_MUERTA_CABINA_DEG,
      'GIRAR_D_PALA',
      'GIRAR_I_PALA'
    );

    const activos = [this.estadoBeta, this.estadoGamma, this.estadoAlpha].filter(
      (c) => c && c !== 'NEUTRO'
    );

    if (activos.length > 1) {
      return {
        calibrado: true,
        comando: 'DETENER',
        conflicto: true,
        deltas: { alpha: dAlpha, beta: dBeta, gamma: dGamma },
        motivo: `Conflicto de ejes (${activos.join(' + ')}) => STOP`,
      };
    }

    const comando = activos[0] || 'DETENER';
    return {
      calibrado: true,
      comando,
      conflicto: false,
      deltas: { alpha: dAlpha, beta: dBeta, gamma: dGamma },
      motivo: comando === 'DETENER' ? 'Posición neutral => STOP' : `Eje activo: ${comando}`,
    };
  }
}