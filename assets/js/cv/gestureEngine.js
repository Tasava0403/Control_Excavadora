import { CV_CONFIG } from './cvConfig.js';

function dist3D(a, b) {
  const dx = (a.x ?? 0) - (b.x ?? 0);
  const dy = (a.y ?? 0) - (b.y ?? 0);
  const dz = (a.z ?? 0) - (b.z ?? 0);
  return Math.hypot(dx, dy, dz);
}

function anguloGrados(a, b, c) {
  const v1x = (a.x ?? 0) - (b.x ?? 0);
  const v1y = (a.y ?? 0) - (b.y ?? 0);
  const v1z = (a.z ?? 0) - (b.z ?? 0);

  const v2x = (c.x ?? 0) - (b.x ?? 0);
  const v2y = (c.y ?? 0) - (b.y ?? 0);
  const v2z = (c.z ?? 0) - (b.z ?? 0);

  const dot = v1x * v2x + v1y * v2y + v1z * v2z;
  const n1 = Math.hypot(v1x, v1y, v1z);
  const n2 = Math.hypot(v2x, v2y, v2z);
  if (n1 < 1e-6 || n2 < 1e-6) return 0;

  const cosTheta = Math.max(-1, Math.min(1, dot / (n1 * n2)));
  return (Math.acos(cosTheta) * 180) / Math.PI;
}

/**
 * Motor puro de gestos para la excavadora IoT.
 * No accede a DOM, window ni red.
 *
 * Mapeo de gestos:
 * - Puño cerrado (cualquiera o ambas manos) => DETENER
 * - Palma abierta (4-5 dedos extendidos) => CONTROL_LED
 * - Mano derecha en pinza (pulgar 4 + índice 8) => CONTROL_SONIDO
 * - Mano izquierda (índice extendido):
 *     * Apunta arriba => AVANZAR
 *     * Apunta abajo => RETROCEDER
 *     * Apunta izquierda / derecha (en vista espejo) => GIRAR_IZQUIERDA / GIRAR_DERECHA
 * - Mano derecha (índice extendido, sin pinza ni palma abierta):
 *     * Apunta arriba => SUBIR_BRAZO
 *     * Apunta abajo => BAJAR_BRAZO
 *     * Apunta izquierda / derecha (en vista espejo) => GIRAR_I_PALA / GIRAR_D_PALA
 */
export class GestureEngine {
  constructor(cfg = CV_CONFIG) {
    this.cfg = cfg;
    this.calibracion = {
      centroX: 0,
      centroY: 0,
      calibrado: false,
    };
    this.pinzaActiva = false;
    this.ultimoComando = null;
  }

  calibrarDesdeLandmarks(landmarksIzq) {
    if (!Array.isArray(landmarksIzq) || landmarksIzq.length < 21) return false;
    const muneca = landmarksIzq[0];
    const mcpMedio = landmarksIzq[9];
    const palma = Math.max(1e-4, dist3D(muneca, mcpMedio));

    this.calibracion = {
      centroX: (mcpMedio.x - muneca.x) / palma,
      centroY: (mcpMedio.y - muneca.y) / palma,
      calibrado: true,
    };
    this.ultimoComando = null;
    return true;
  }

  resetEstado() {
    this.pinzaActiva = false;
    this.ultimoComando = null;
  }

  analizarMano(landmarks) {
    if (!Array.isArray(landmarks) || landmarks.length < 21) {
      return {
        valido: false,
        esPuno: false,
        esPalmaAbierta: false,
        esPinza: false,
        indiceExtendido: false,
        dirIndice: 'NEUTRO',
        scoreHeuristico: 0,
      };
    }

    const muneca = landmarks[0];
    const mcpMedio = landmarks[9];
    const palma = Math.max(1e-4, dist3D(muneca, mcpMedio));

    // Ángulos PIP-DIP-TIP de índice, medio, anular y meñique
    const angIndice = anguloGrados(landmarks[5], landmarks[6], landmarks[8]);
    const angMedio = anguloGrados(landmarks[9], landmarks[10], landmarks[12]);
    const angAnular = anguloGrados(landmarks[13], landmarks[14], landmarks[16]);
    const angMenique = anguloGrados(landmarks[17], landmarks[18], landmarks[20]);

    const dobladoUmbral = this.cfg.DEDO_DOBLADO_ANGULO_DEG;
    const extendidoUmbral = this.cfg.DEDO_EXTENDIDO_ANGULO_DEG;

    const dedosDoblados = [angIndice, angMedio, angAnular, angMenique].filter(
      (a) => a > 0 && a < dobladoUmbral
    ).length;

    const dedosExtendidos = [angIndice, angMedio, angAnular, angMenique].filter(
      (a) => a >= extendidoUmbral
    ).length;

    // Distancia pulgar (4) a índice (8) normalizada por tamaño de palma
    const distPulgarIndiceNorm = dist3D(landmarks[4], landmarks[8]) / palma;
    const umbralPinza = this.pinzaActiva
      ? this.cfg.PINZA_UMBRAL_RATIO + this.cfg.PINZA_HISTERESIS_RATIO
      : this.cfg.PINZA_UMBRAL_RATIO;
    const esPinza = distPulgarIndiceNorm <= umbralPinza;
    this.pinzaActiva = esPinza;

    const esPuno = dedosDoblados >= 3 && dedosExtendidos === 0 && !esPinza;
    const esPalmaAbierta = dedosExtendidos >= 4 && !esPinza;
    const indiceExtendido = angIndice >= extendidoUmbral && !esPinza && !esPalmaAbierta;

    // Vector del dedo índice: MCP (5) -> punta (8), normalizado por palma
    // En coordenadas de imagen (y crece hacia abajo), dx en vista espejo se invierte
    const idxBase = landmarks[5];
    const idxPunta = landmarks[8];
    const dxEspejo = -((idxPunta.x - idxBase.x) / palma);
    const dyImagen = (idxPunta.y - idxBase.y) / palma;

    const umbralDir = 0.35;
    let dirIndice = 'NEUTRO';
    if (indiceExtendido) {
      if (Math.abs(dyImagen) >= Math.abs(dxEspejo)) {
        if (dyImagen < -umbralDir) dirIndice = 'ARRIBA';
        else if (dyImagen > umbralDir) dirIndice = 'ABAJO';
      } else {
        if (dxEspejo < -umbralDir) dirIndice = 'IZQUIERDA';
        else if (dxEspejo > umbralDir) dirIndice = 'DERECHA';
      }
    }

    const scoreHeuristico = Math.round(
      Math.max(
        0,
        Math.min(
          this.cfg.SCORE_HEURISTICO_MAX,
          (palma / 0.25) * 60 + dedosExtendidos * 8
        )
      )
    );

    return {
      valido: true,
      palma,
      esPuno,
      esPalmaAbierta,
      esPinza,
      indiceExtendido,
      dirIndice,
      dxEspejo,
      dyImagen,
      scoreHeuristico,
    };
  }

  _resolverComandoIzquierda(infoIzq) {
    if (!infoIzq.valido) return null;
    if (infoIzq.dirIndice === 'ARRIBA') return 'AVANZAR';
    if (infoIzq.dirIndice === 'ABAJO') return 'RETROCEDER';
    if (infoIzq.dirIndice === 'IZQUIERDA') return 'GIRAR_I_PALA';
    if (infoIzq.dirIndice === 'DERECHA') return 'GIRAR_D_PALA';
    return null;
  }

  _resolverComandoDerecha(infoDer) {
    if (!infoDer.valido) return null;
    if (infoDer.esPinza) return 'CONTROL_SONIDO';
    if (infoDer.dirIndice === 'ARRIBA') return 'SUBIR_BRAZO';
    if (infoDer.dirIndice === 'ABAJO') return 'BAJAR_BRAZO';
    if (infoDer.dirIndice === 'IZQUIERDA') return 'GIRAR_IZQUIERDA';
    if (infoDer.dirIndice === 'DERECHA') return 'GIRAR_DERECHA';
    return null;
  }

  /**
   * Evalúa manos ya etiquetadas por lateralidad real ('Izquierda' | 'Derecha').
   * Devuelve { comando, ambiguo, motivo, scoreHeuristico }.
   */
  evaluar({ izquierda = null, derecha = null } = {}) {
    const infoIzq = this.analizarMano(izquierda);
    const infoDer = this.analizarMano(derecha);

    if (!infoIzq.valido && !infoDer.valido) {
      return {
        comando: null,
        ambiguo: true,
        motivo: 'Sin manos detectadas',
        scoreHeuristico: 0,
      };
    }

    // 1. Prioridad máxima: puño cerrado en cualquiera de las manos => DETENER
    if ((infoIzq.valido && infoIzq.esPuno) || (infoDer.valido && infoDer.esPuno)) {
      this.ultimoComando = 'DETENER';
      return {
        comando: 'DETENER',
        ambiguo: false,
        motivo: 'Puño cerrado => DETENER',
        scoreHeuristico: 95,
      };
    }

    // 2. Palma abierta => CONTROL_LED
    if ((infoDer.valido && infoDer.esPalmaAbierta) || (infoIzq.valido && infoIzq.esPalmaAbierta)) {
      this.ultimoComando = 'CONTROL_LED';
      return {
        comando: 'CONTROL_LED',
        ambiguo: false,
        motivo: 'Palma abierta => CONTROL_LED',
        scoreHeuristico: 88,
      };
    }

    const cmdIzq = this._resolverComandoIzquierda(infoIzq);
    const cmdDer = this._resolverComandoDerecha(infoDer);

    // 3. Conflicto si ambas manos emiten comandos distintos al mismo tiempo => DETENER
    if (cmdIzq && cmdDer && cmdIzq !== cmdDer) {
      this.ultimoComando = 'DETENER';
      return {
        comando: 'DETENER',
        ambiguo: false,
        motivo: `Conflicto entre manos (${cmdIzq} vs ${cmdDer}) => DETENER`,
        scoreHeuristico: 50,
      };
    }

    const comandoFinal = cmdDer || cmdIzq;
    if (!comandoFinal) {
      return {
        comando: null,
        ambiguo: true,
        motivo: 'Gesto neutro o dirección del índice no definida',
        scoreHeuristico: infoIzq.valido ? infoIzq.scoreHeuristico : infoDer.scoreHeuristico,
      };
    }

    this.ultimoComando = comandoFinal;
    return {
      comando: comandoFinal,
      ambiguo: false,
      motivo: cmdDer ? `Mano derecha => ${comandoFinal}` : `Mano izquierda => ${comandoFinal}`,
      scoreHeuristico: cmdDer ? infoDer.scoreHeuristico : infoIzq.scoreHeuristico,
    };
  }
}