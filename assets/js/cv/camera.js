export class CameraManager {
  constructor(videoEl, canvasEl) {
    this.video = videoEl;
    this.canvas = canvasEl;
    this.ctx = canvasEl?.getContext('2d') || null;
    this.stream = null;
  }

  isOpen() {
    return Boolean(this.stream && this.stream.active);
  }

  async open() {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('La cámara no es compatible o requiere contexto seguro (HTTPS / localhost).');
    }
    if (this.isOpen()) return this.video;

    this.stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: 'user',
        width: { ideal: 640 },
        height: { ideal: 480 },
      },
      audio: false,
    });

    this.video.srcObject = this.stream;
    await this.video.play();
    this.syncCanvasSize();
    return this.video;
  }

  syncCanvasSize() {
    if (!this.video || !this.canvas) return;
    const w = this.video.videoWidth || 640;
    const h = this.video.videoHeight || 480;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  clearCanvas() {
    if (!this.ctx || !this.canvas) return;
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  close() {
    if (this.stream) {
      this.stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          /* ignora */
        }
      });
      this.stream = null;
    }
    if (this.video) {
      this.video.pause();
      this.video.srcObject = null;
    }
    this.clearCanvas();
  }
}