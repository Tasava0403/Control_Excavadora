import { FilesetResolver, HandLandmarker } from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs';
import { CV_CONFIG } from './cvConfig.js';

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

export class HandTracker {
  constructor(cfg = CV_CONFIG) {
    this.cfg = cfg;
    this.landmarker = null;
    this.initializing = false;
    this.lastVideoTime = -1;
    this.lastTimestampMs = 0;
  }

  async init() {
    if (this.landmarker) return this.landmarker;
    if (this.initializing) return null;

    this.initializing = true;
    try {
      const vision = await FilesetResolver.forVisionTasks(this.cfg.WASM_BASE);
      this.landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: this.cfg.MODEL_ASSET_PATH,
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numHands: this.cfg.NUM_HANDS,
        minHandDetectionConfidence: this.cfg.MIN_DETECTION_CONFIDENCE,
        minHandPresenceConfidence: this.cfg.MIN_PRESENCE_CONFIDENCE,
        minTrackingConfidence: this.cfg.MIN_TRACKING_CONFIDENCE,
      });
      return this.landmarker;
    } finally {
      this.initializing = false;
    }
  }

  /**
   * Detecta sobre un <video> activo solo si el fotograma avanzó.
   * Devuelve { nuevoFrame, izquierda, derecha, manos }.
   */
  detectFrame(videoEl, rawNowMs = performance.now()) {
    if (!this.landmarker || !videoEl || videoEl.readyState < 2) {
      return { nuevoFrame: false, izquierda: null, derecha: null, manos: [] };
    }

    const currentVideoTime = videoEl.currentTime;
    if (currentVideoTime === this.lastVideoTime) {
      return { nuevoFrame: false, izquierda: null, derecha: null, manos: [] };
    }
    this.lastVideoTime = currentVideoTime;

    const timestampMs = Math.max(this.lastTimestampMs + 1, Math.round(rawNowMs));
    this.lastTimestampMs = timestampMs;

    const results = this.landmarker.detectForVideo(videoEl, timestampMs);
    const landmarksList = results?.landmarks || [];
    const handednessList = results?.handednesses || [];

    let izquierda = null;
    let derecha = null;
    const manos = [];

    landmarksList.forEach((lm, idx) => {
      // MediaPipe handedness: 'Left' corresponde a la mano izquierda anatómica del usuario
      const rawLabel = handednessList[idx]?.[0]?.categoryName || '';
      const lateralidad = rawLabel === 'Left' ? 'Izquierda' : rawLabel === 'Right' ? 'Derecha' : 'Desconocida';

      if (lateralidad === 'Izquierda' && !izquierda) izquierda = lm;
      if (lateralidad === 'Derecha' && !derecha) derecha = lm;

      manos.push({ lateralidad, landmarks: lm });
    });

    return { nuevoFrame: true, izquierda, derecha, manos };
  }

  /**
   * Dibuja puntos y conexiones en canvas con coordenadas espejo (x invertida)
   * sin alterar la etiqueta de lateralidad real.
   */
  drawLandmarks(canvasEl, manos, mirror = true) {
    if (!canvasEl) return;
    const ctx = canvasEl.getContext('2d');
    if (!ctx) return;

    const w = canvasEl.width;
    const h = canvasEl.height;
    ctx.clearRect(0, 0, w, h);

    const toX = (normX) => (mirror ? (1 - normX) * w : normX * w);
    const toY = (normY) => normY * h;

    manos.forEach(({ lateralidad, landmarks }) => {
      if (!Array.isArray(landmarks) || landmarks.length < 21) return;

      ctx.save();
      ctx.lineWidth = 2;
      ctx.strokeStyle = lateralidad === 'Izquierda' ? '#38bdf8' : '#f59e0b';
      ctx.fillStyle = lateralidad === 'Izquierda' ? '#7dd3fc' : '#fcd34d';

      for (const [i, j] of HAND_CONNECTIONS) {
        const a = landmarks[i];
        const b = landmarks[j];
        if (!a || !b) continue;
        ctx.beginPath();
        ctx.moveTo(toX(a.x), toY(a.y));
        ctx.lineTo(toX(b.x), toY(b.y));
        ctx.stroke();
      }

      for (const pt of landmarks) {
        ctx.beginPath();
        ctx.arc(toX(pt.x), toY(pt.y), 3.5, 0, Math.PI * 2);
        ctx.fill();
      }

      if (landmarks[0]) {
        ctx.font = 'bold 13px system-ui, sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(lateralidad, Math.max(8, toX(landmarks[0].x) - 24), Math.max(18, toY(landmarks[0].y) - 10));
      }
      ctx.restore();
    });
  }

  dispose() {
    if (this.landmarker) {
      try {
        this.landmarker.close();
      } catch {
        /* ignora */
      }
      this.landmarker = null;
    }
    this.lastVideoTime = -1;
  }
}