import { GYRO_CONFIG } from './gyroConfig.js';

/**
 * Detecta sacudida vertical (arriba/abajo) mediante:
 * 1) Aceleración vertical inicial >= umbral (m/s²)
 * 2) Frenado/inversión de signo dentro de [ventanaMinMs, ventanaMaxMs]
 * Sin contar dos veces el mismo gesto y bloqueando re-disparo durante bloqueoMs.
 */
export class ShakeEngine {
  constructor(cfg = GYRO_CONFIG) {
    this.cfg = cfg;
    this.fase = 'IDLE'; // 'IDLE' | 'IMPULSO_ARRIBA' | 'IMPULSO_ABAJO'
    this.impulsoAtMs = 0;
    this.bloqueadoHastaMs = 0;
  }

  reset() {
    this.fase = 'IDLE';
    this.impulsoAtMs = 0;
    this.bloqueadoHastaMs = 0;
  }

  isSuspendingOrientation(nowMs) {
    return this.fase !== 'IDLE' || nowMs < this.bloqueadoHastaMs;
  }

  /**
   * @param {number} ayVertical Aceleración vertical en eje mundial (m/s²), positiva hacia arriba.
   * @param {number} nowMs Tiempo monotónico (ms).
   */
  procesarAceleracionVertical(ayVertical, nowMs) {
    if (typeof ayVertical !== 'number' || Number.isNaN(ayVertical)) {
      return { detectado: false, comando: null, suspendeOrientacion: this.isSuspendingOrientation(nowMs) };
    }

    if (nowMs < this.bloqueadoHastaMs) {
      this.fase = 'IDLE';
      return { detectado: false, comando: null, suspendeOrientacion: true };
    }

    const umbral = this.cfg.SACUDIDA_UMBRAL_MS2;
    const minW = this.cfg.SACUDIDA_VENTANA_MIN_MS;
    const maxW = this.cfg.SACUDIDA_VENTANA_MAX_MS;

    if (this.fase === 'IDLE') {
      if (ayVertical >= umbral) {
        this.fase = 'IMPULSO_ARRIBA';
        this.impulsoAtMs = nowMs;
      } else if (ayVertical <= -umbral) {
        this.fase = 'IMPULSO_ABAJO';
        this.impulsoAtMs = nowMs;
      }
      return {
        detectado: false,
        comando: null,
        suspendeOrientacion: this.isSuspendingOrientation(nowMs),
      };
    }

    const dt = nowMs - this.impulsoAtMs;
    if (dt > maxW) {
      this.fase = 'IDLE';
      return { detectado: false, comando: null, suspendeOrientacion: false };
    }

    // Fase de frenado / desaceleración en sentido opuesto dentro de la ventana
    if (this.fase === 'IMPULSO_ARRIBA' && dt >= minW && ayVertical <= -umbral * 0.65) {
      this.fase = 'IDLE';
      this.bloqueadoHastaMs = nowMs + this.cfg.SACUDIDA_BLOQUEO_MS;
      return {
        detectado: true,
        comando: 'SUBIR_BRAZO',
        suspendeOrientacion: true,
        motivo: `Sacudida arriba + frenado (${Math.round(dt)} ms)`,
      };
    }

    if (this.fase === 'IMPULSO_ABAJO' && dt >= minW && ayVertical >= umbral * 0.65) {
      this.fase = 'IDLE';
      this.bloqueadoHastaMs = nowMs + this.cfg.SACUDIDA_BLOQUEO_MS;
      return {
        detectado: true,
        comando: 'BAJAR_BRAZO',
        suspendeOrientacion: true,
        motivo: `Sacudida abajo + frenado (${Math.round(dt)} ms)`,
      };
    }

    return {
      detectado: false,
      comando: null,
      suspendeOrientacion: true,
    };
  }
}