import { GYRO_CONFIG } from './gyroConfig.js';

export function normalizarAngulo360(deg) {
  if (typeof deg !== 'number' || Number.isNaN(deg)) return null;
  return ((deg % 360) + 360) % 360;
}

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
  }

  calibrar({ alpha = 0, beta = 0, gamma = 0 }) {
    this.neutral = {
      alpha: normalizarAngulo360(alpha ?? 0),
      beta: Number(beta ?? 0),
      gamma: Number(gamma ?? 0),
    };
    return this.neutral;
  }

  limpiarCalibracion() {
    this.neutral = null;
  }

  /**
   * Clasifica un ángulo relativo en [-90, 90] según rangos y bandas DETENER:
   * - [-8, +8] => DETENER
   * - (-40, -8) => neg45 (ej. AVANZAR / GIRAR_IZQUIERDA)
   * - [-50, -40] => DETENER
   * - [-90, -50) => neg90 (ej. BAJAR_BRAZO / GIRAR_I_PALA)
   * - (+8, +40) => pos45 (ej. RETROCEDER / GIRAR_DERECHA)
   * - [+40, +50] => DETENER
   * - (+50, +90] => pos90 (ej. SUBIR_BRAZO / GIRAR_D_PALA)
   */
  _clasificarAngulo(angulo, cmdNeg45, cmdPos45, cmdNeg90, cmdPos90) {
    const cero = this.cfg.NEUTRO_CERO_DEG;
    const min45 = this.cfg.TRANSICION_45_MIN_DEG;
    const max45 = this.cfg.TRANSICION_45_MAX_DEG;
    const lim90 = this.cfg.LIMITE_EXTREMO_DEG;

    const absA = Math.abs(angulo);

    // Zona central alrededor de 0°
    if (absA <= cero) return 'DETENER';

    // Banda de transición alrededor de ±45°
    if (absA >= min45 && absA <= max45) return 'DETENER';

    // Fuera de rango [-90°, +90°] => precaución DETENER
    if (absA > lim90) return 'DETENER';

    if (angulo < 0) {
      if (absA < min45) return cmdNeg45;
      return cmdNeg90;
    } else {
      if (absA < min45) return cmdPos45;
      return cmdPos90;
    }
  }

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
        motivo: 'Datos incompletos',
      };
    }

    const betaAj = ajustarPorOrientacionPantalla(screenAngle, beta);
    const gammaAj = ajustarPorOrientacionPantalla(screenAngle, gamma);

    const dBeta = betaAj - this.neutral.beta;
    const dGamma = gammaAj - this.neutral.gamma;
    const dAlpha = diferenciaCircularDeg(alpha ?? this.neutral.alpha, this.neutral.alpha);

    // Beta: 0 a -45 AVANZAR, 0 a +45 RETROCEDER, -45 a -90 BAJAR_BRAZO, +45 a +90 SUBIR_BRAZO
    const cmdBeta = this._clasificarAngulo(
      dBeta,
      'AVANZAR',
      'RETROCEDER',
      'BAJAR_BRAZO',
      'SUBIR_BRAZO'
    );

    // Gamma: 0 a -45 GIRAR_IZQUIERDA, 0 a +45 GIRAR_DERECHA, -45 a -90 GIRAR_I_PALA, +45 a +90 GIRAR_D_PALA
    const cmdGamma = this._clasificarAngulo(
      dGamma,
      'GIRAR_IZQUIERDA',
      'GIRAR_DERECHA',
      'GIRAR_I_PALA',
      'GIRAR_D_PALA'
    );

    const activos = [cmdBeta, cmdGamma].filter((c) => c && c !== 'DETENER');

    if (activos.length > 1) {
      return {
        calibrado: true,
        comando: 'DETENER',
        conflicto: true,
        deltas: { alpha: dAlpha, beta: dBeta, gamma: dGamma },
        motivo: `Conflicto de ejes (${activos.join(' + ')}) => DETENER`,
      };
    }

    const comando = activos[0] || 'DETENER';
    return {
      calibrado: true,
      comando,
      conflicto: false,
      deltas: { alpha: dAlpha, beta: dBeta, gamma: dGamma },
      motivo: comando === 'DETENER' ? 'Zona DETENER (11)' : `Comando ${comando}`,
    };
  }
}