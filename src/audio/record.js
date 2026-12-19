/* RECORDING YOUR OWN VOICE — microphone access, a cap on length, and honest refusals.
   iOS re-asks for the microphone on every cold launch of an installed web app (WebKit 327237),
   and needs HTTPS + a tap to allow it. There is no speech recognition here: the clip is kept, not judged. */

const PREFERRED = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];

export function recorderSupported() {
  return typeof MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
}

function mime() {
  if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return '';
  return PREFERRED.find((t) => { try { return MediaRecorder.isTypeSupported(t); } catch { return false; } }) || '';
}

function explain(e) {
  const name = e?.name || '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Microphone access was refused.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone here.';
  if (name === 'NotReadableError') return 'The microphone is busy elsewhere.';
  if (!globalThis.isSecureContext) return 'The microphone needs HTTPS.';
  return `The microphone would not start (${name || e?.message || 'error'}).`;
}

/** Starts a recording; answers a handle with stop() and done (a promise for the clip). */
export async function startRecording({ maxSeconds = 6 } = {}) {
  if (!recorderSupported()) return { ok: false, why: 'Recording is not available in this browser.' };
  if (!globalThis.isSecureContext) return { ok: false, why: 'The microphone needs HTTPS.' };

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch (e) {
    return { ok: false, why: explain(e) };
  }

  let recorder;
  try {
    const type = mime();
    recorder = type ? new MediaRecorder(stream, { mimeType: type }) : new MediaRecorder(stream);
  } catch (e) {
    stream.getTracks().forEach((t) => t.stop());
    return { ok: false, why: `The recorder would not start (${e?.message || 'error'}).` };
  }

  const chunks = [];
  let settled = false;
  let limit = null;
  let resolveDone;
  const done = new Promise((resolve) => { resolveDone = resolve; });

  const finish = (result) => {
    if (settled) return;
    settled = true;
    clearTimeout(limit);
    resolveDone(result);
  };

  const stop = () => {
    if (settled) return;
    clearTimeout(limit);
    try {
      if (recorder.state !== 'inactive') recorder.stop();
      else finish({ ok: false, why: 'The recording was empty.' });
    } catch {
      finish({ ok: false, why: 'The recorder would not stop.' });
    }
  };

  recorder.ondataavailable = (ev) => { if (ev.data && ev.data.size) chunks.push(ev.data); };
  recorder.onerror = (ev) => { stream.getTracks().forEach((t) => t.stop()); finish({ ok: false, why: `Recording failed (${ev?.error?.name || 'error'}).` }); };
  recorder.onstop = () => {
    stream.getTracks().forEach((t) => t.stop());
    const blob = new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type || 'audio/mp4' });
    finish(blob.size ? { ok: true, blob } : { ok: false, why: 'The recording was empty.' });
  };

  limit = setTimeout(stop, Math.max(1, maxSeconds) * 1000);
  try {
    recorder.start();
  } catch (e) {
    stream.getTracks().forEach((t) => t.stop());
    finish({ ok: false, why: `The recorder would not start (${e?.message || 'error'}).` });
  }

  return { ok: true, stop, done };
}
