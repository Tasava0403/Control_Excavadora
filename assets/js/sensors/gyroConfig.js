export const GYRO_CONFIG = Object.freeze({
  // Bandas de seguridad DETENER (estado 11)
  NEUTRO_CERO_DEG: 8,          // [-8°, +8°] => DETENER
  TRANSICION_45_MIN_DEG: 40,   // [40°, 50°] y [-50°, -40°] => DETENER
  TRANSICION_45_MAX_DEG: 50,
  LIMITE_EXTREMO_DEG: 90,

  HISTERESIS_DEG: 2,
  ESTABILIDAD_MS: 250,
  PERDIDA_DATOS_MS: 200,
  STALE_EVENT_MS: 400,

  // Detección de dispositivo quieto en superficie (ms sin cambio significativo)
  QUIETO_REPOSO_MS: 1200,
  QUIETO_DELTA_TOL_DEG: 1.2,

  // Sacudida vertical (m/s²) y tiempos
  SACUDIDA_UMBRAL_MS2: 5,
  SACUDIDA_VENTANA_MIN_MS: 100,
  SACUDIDA_VENTANA_MAX_MS: 300,
  SACUDIDA_BLOQUEO_MS: 800,
  PULSO_SIMULADO_MS: 500,

  // Suavizado exponencial
  ALPHA_FILTRO_ORIENTACION: 0.35,
  ALPHA_FILTRO_ACELERACION: 0.4,
});