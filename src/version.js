/* The build the phone is running: the service worker cache is named after sw.js's VERSION. */
export async function shellVersion() {
  try {
    const keys = (await caches.keys()).filter((k) => k.startsWith('ylf-iphone-v'));
    const num = (k) => parseInt(k.slice('ylf-iphone-v'.length), 10) || 0;
    keys.sort((a, b) => num(a) - num(b));
    return keys[keys.length - 1] ?? '';
  } catch { return ''; }
}
