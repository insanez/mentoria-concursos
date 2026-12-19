import { useEffect, useRef, useState } from 'react';
import workerPath from 'tesseract.js/dist/worker.min.js?url';
import type { Worker as OcrWorker } from 'tesseract.js';
import { parseTecScore, scoreDifference, type TecScore } from './tec-score';

const EMPTY_SCORE: TecScore = { total: 0, correct: 0, wrong: 0 };
const SAMPLE_INTERVAL = 1100;

type CropTrack = MediaStreamTrack & { cropTo?(target: unknown): Promise<void> };
type CaptureWindow = Window & { CropTarget?: { fromElement(element: Element): Promise<unknown> } };

interface Capture {
  stream?: MediaStream;
  video?: HTMLVideoElement;
  worker?: OcrWorker;
  timer?: number;
}

function dispose(capture: Capture) {
  window.clearTimeout(capture.timer);
  capture.stream?.getTracks().forEach((track) => track.stop());
  if (capture.video) {
    capture.video.pause();
    capture.video.srcObject = null;
  }
  void capture.worker?.terminate().catch(() => undefined);
}

export function useTecCapture() {
  const currentCapture = useRef<Capture | null>(null);
  const [count, setCount] = useState(EMPTY_SCORE);
  const [active, setActive] = useState(false);
  const [status, setStatus] = useState('Aguardando início.');
  const [needsReview, setNeedsReview] = useState(false);

  useEffect(() => () => {
    const capture = currentCapture.current;
    currentCapture.current = null;
    if (capture) dispose(capture);
  }, []);

  function stop(message = 'Contagem encerrada.') {
    const capture = currentCapture.current;
    currentCapture.current = null;
    if (capture) dispose(capture);
    setActive(false);
    setStatus(message);
  }

  async function start(frame: HTMLIFrameElement) {
    if (currentCapture.current) return;
    const crop = (window as CaptureWindow).CropTarget;
    if (!navigator.mediaDevices?.getDisplayMedia || !crop) {
      setStatus('Use o Chrome ou Edge no computador para contar automaticamente.');
      return;
    }

    const capture: Capture = {};
    currentCapture.current = capture;
    setActive(true);
    setStatus('No navegador, compartilhe somente esta aba.');
    try {
      const options = { video: { displaySurface: 'browser' }, audio: false, preferCurrentTab: true };
      const stream = await navigator.mediaDevices.getDisplayMedia(options);
      if (currentCapture.current !== capture) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      capture.stream = stream;
      const track: CropTrack | undefined = stream.getVideoTracks()[0];
      if (!track?.cropTo || track.getSettings().displaySurface !== 'browser') {
        stop('Selecione esta aba da Mentoria, em vez de uma janela ou tela inteira.');
        return;
      }
      track.addEventListener('ended', () => {
        if (currentCapture.current === capture) stop('Compartilhamento encerrado. Confira os números antes de registrar.');
      }, { once: true });
      try {
        await track.cropTo(await crop.fromElement(frame));
      } catch {
        if (currentCapture.current === capture) stop('Não foi possível recortar o caderno. Compartilhe esta aba da Mentoria.');
        return;
      }
      if (currentCapture.current !== capture) return;
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.srcObject = stream;
      capture.video = video;
      await video.play();
      if (currentCapture.current !== capture) return;

      setStatus('Preparando a leitura. Aguarde o placar inicial para responder.');
      const { createWorker, PSM } = await import('tesseract.js');
      if (currentCapture.current !== capture) return;
      const worker = await createWorker('eng', 1, { workerPath, errorHandler: () => {
        if (currentCapture.current === capture) stop('A leitura automática falhou. Confira a contagem ou registre manualmente.');
      } });
      if (currentCapture.current !== capture) {
        await worker.terminate();
        return;
      }
      capture.worker = worker;
      await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
      if (currentCapture.current !== capture) return;

      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas indisponível');

      let baseline: TecScore | null = null;
      let last: TecScore | null = null;
      let candidate: TecScore | null = null;
      setCount(EMPTY_SCORE);
      setNeedsReview(false);
      setStatus('Procurando o placar inicial. Mantenha o topo da questão visível.');

      async function sample() {
        if (currentCapture.current !== capture || !ctx) return;
        try {
          const scale = video.videoWidth / frame.clientWidth;
          const height = Math.min(video.videoHeight, Math.round(270 * scale));
          const width = Math.min(video.videoWidth, Math.round(860 * scale));
          if (!width || !height || !Number.isFinite(scale)) {
            candidate = null;
            setStatus('Leitura pausada. Mostre o placar do TEC.');
            capture.timer = window.setTimeout(() => void sample(), SAMPLE_INTERVAL);
            return;
          }
          canvas.width = Math.min(1800, Math.max(1100, width));
          canvas.height = Math.round(height * canvas.width / width);
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(video, 0, 0, width, height, 0, 0, canvas.width, canvas.height);
          const { data } = await worker.recognize(canvas);
          if (currentCapture.current !== capture) return;
          let score = parseTecScore(data.text);
          if (!score) {
            const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
            for (let i = 0; i < pixels.data.length; i += 4) {
              const brightness = (pixels.data[i] + pixels.data[i + 1] + pixels.data[i + 2]) / 3;
              const value = brightness > 120 ? 0 : 255;
              pixels.data[i] = value;
              pixels.data[i + 1] = value;
              pixels.data[i + 2] = value;
            }
            ctx.putImageData(pixels, 0, 0);
            score = parseTecScore((await worker.recognize(canvas)).data.text);
          }
          if (!score) {
            candidate = null;
            setStatus('Leitura pausada. Mostre o placar do TEC.');
          } else if (candidate?.total === score.total && candidate.correct === score.correct && candidate.wrong === score.wrong) {
            baseline ??= score;
            const difference = scoreDifference(baseline, score);
            if (!difference || (last && !scoreDifference(last, score))) {
              setNeedsReview(true);
              stop('O placar do TEC mudou fora da sequência. Confira e ajuste manualmente antes de registrar.');
              return;
            }
            last = score;
            setCount(difference);
            setStatus('Contagem ativa. Você pode responder no quadro.');
          } else {
            setStatus(baseline ? 'Conferindo o placar.' : 'Confirmando o placar inicial. Aguarde para responder.');
          }
          candidate = score;
          capture.timer = window.setTimeout(() => void sample(), SAMPLE_INTERVAL);
        } catch {
          if (currentCapture.current === capture) stop('A leitura automática falhou. Confira a contagem ou registre manualmente.');
        }
      }

      void sample();
    } catch (error) {
      if (currentCapture.current !== capture) return;
      stop(error instanceof DOMException && error.name === 'NotAllowedError'
        ? 'Compartilhamento cancelado.'
        : 'Não foi possível iniciar a leitura automática. Você pode registrar manualmente.');
    }
  }

  return { active, count, needsReview, start, status, stop };
}
