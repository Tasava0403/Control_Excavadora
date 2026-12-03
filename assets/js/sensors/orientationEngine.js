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

  _clasificarAngulo(angulo, cmdNeg45, cmdPos45, cmdNeg90, cmdPos90, cmdPrevio = null) {
    const cero = this.cfg.NEUTRO_CERO_DEG;
    const min45 = this.cfg.TRANSICION_45_MIN_DEG;
    const max45 = this.cfg.TRANSICION_45_MAX_DEG;
    const lim90 = this.cfg.LIMITE_EXTREMO_DEG;
    const hist = this.cfg.HISTERESIS_DEG;

    const absA = Math.abs(angulo);

    // Si el comando previo ya era este mismo movimiento, exigimos un margen extra para soltarlo
    const esPrevioNeg45 = cmdPrevio === cmdNeg45;
    const esPrevioPos45 = cmdPrevio === cmdPos45;
    const esPrevioNeg90 = cmdPrevio === cmdNeg90;
    const esPrevioPos90 = cmdPrevio === cmdPos90;

    if (angulo < 0) {
      const limiteInferiorNeg45 = esPrevioNeg45 ? Math.max(1, cero - hist) : cero;
      const limiteSuperiorNeg45 = esPrevioNeg45 ? min45 + hist : min45;
      const limiteInferiorNeg90 = esPrevioNeg90 ? Math.max(1, max45 - hist) : max45;

      if (absA < limiteInferiorNeg45) return 'DETENER';
      if (absA < limiteSuperiorNeg45) return cmdNeg45;
      if (absA <= max45 && !esPrevioNeg90) return 'DETENER';
      if (absA >= limiteInferiorNeg90 && absA <= lim90) return cmdNeg90;
      return 'DETENER';
    }

    if (angulo > 0) {
      const limiteInferiorPos45 = esPrevioPos45 ? Math.max(1, cero - hist) : cero;
      const limiteSuperiorPos45 = esPrevioPos45 ? min45 + hist : min45;
      const limiteInferiorPos90 = esPrevioPos90 ? Math.max(1, max45 - hist) : max45;

      if (absA < limiteInferiorPos45) return 'DETENER';
      if (absA < limiteSuperiorPos45) return cmdPos45;
      if (absA <= max45 && !esPrevioPos90) return 'DETENER';
      if (absA >= limiteInferiorPos90 && absA <= lim90) return cmdPos90;
      return 'DETENER';
    }

    return 'DETENER';
  }

  evaluar({ alpha, beta, gamma, screenAngle = 0, comandoPrevio = null }) {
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

    const cmdBeta = this._clasificarAngulo(
      dBeta,
      'AVANZAR',
      'RETROCEDER',
      'BAJAR_BRAZO',
      'SUBIR_BRAZO',
      comandoPrevio
    );

    const cmdGamma = this._clasificarAngulo(
      dGamma,
      'GIRAR_IZQUIERDA',
      'GIRAR_DERECHA',
      'GIRAR_I_PALA',
      'GIRAR_D_PALA',
      comandoPrevio
    );

    const absBeta = Math.abs(dBeta);
    const absGamma = Math.abs(dGamma);

    const ejeDominante = absBeta >= absGamma ? 'BETA' : 'GAMMA';
    const comando = ejeDominante === 'BETA' ? cmdBeta : cmdGamma;

    return {
      calibrado: true,
      comando: comando || 'DETENER',
      conflicto: false,
      deltas: { alpha: dAlpha, beta: dBeta, gamma: dGamma },
      motivo: `Eje dominante ${ejeDominante} (${comando || 'DETENER'})`,
    };
  }
}