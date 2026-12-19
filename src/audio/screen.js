/* KEEPING THE SCREEN AWAKE — and saying so plainly when the browser will not.
   iOS: Wake Lock exists in Safari tabs from 16.4, but in an INSTALLED Home Screen app only from 18.4.
   The lock is released by the system whenever the page is hidden, so it is re-taken on return. */

export function supported() {
  return typeof navigator !== 'undefined' && 'wakeLock' in navigator && typeof navigator.wakeLock.request === 'function';
}

export async function holdScreenOn() {
  if (!supported()) {
    return { held: false, why: 'This browser has no screen wake lock — the screen may turn off during playback.' };
  }
  let sentinel = null;
  let released = false;
  const reacquire = async () => {
    if (released || document.visibilityState !== 'visible') return;
    try { sentinel = await navigator.wakeLock.request('screen'); sentinel.addEventListener?.('release', () => { sentinel = null; }); } catch { /* next return tries again */ }
  };
  try {
    sentinel = await navigator.wakeLock.request('screen');
    sentinel.addEventListener?.('release', () => { sentinel = null; });
  } catch (e) {
    return { held: false, why: `The screen lock was refused (${e?.name || 'error'}${e?.message ? `: ${e.message}` : ''}) — the screen may turn off during playback.` };
  }
  document.addEventListener('visibilitychange', reacquire);
  return {
    held: true,
    async release() {
      released = true;
      document.removeEventListener('visibilitychange', reacquire);
      try { await sentinel?.release(); } catch { /* already gone */ }
      sentinel = null;
    },
  };
}
