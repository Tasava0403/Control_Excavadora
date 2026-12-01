export const CV_CONFIG = Object.freeze({
  MEDIAPIPE_VERSION: '0.10.14',
  WASM_BASE: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm',
  MODEL_ASSET_PATH:
    'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',

  NUM_HANDS: 2,
  MIN_DETECTION_CONFIDENCE: 0.65,
  MIN_PRESENCE_CONFIDENCE: 0.65,
  MIN_TRACKING_CONFIDENCE: 0.65,

  // Limita FPS de inferencia si la CPU/GPU lo requiere (0 = cada fotograma nuevo)
  MAX_INFERENCE_FPS: 24,

  // Tiempos de control seguro (ms)
  ESTABILIDAD_GESTOS_MS: 250,
  PERDIDA_STOP_MS: 200,

  // Calibración, zona muerta e histéresis para inclinación de mano izquierda
  ZONA_MUERTA_INCLINACION: 0.14,
  HISTERESIS_INCLINACION: 0.05,

  // Umbrales normalizados por tamaño de palma (distancia muñeca 0 -> MCP medio 9)
  PINZA_UMBRAL_RATIO: 0.34,
  PINZA_HISTERESIS_RATIO: 0.06,
  DEDO_EXTENDIDO_ANGULO_DEG: 145,
  DEDO_DOBLADO_ANGULO_DEG: 105,

  // Puntaje heurístico visual (nunca equivale a certeza física)
  SCORE_HEURISTICO_MAX: 100,
});