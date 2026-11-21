const DEVICE_KEY = 'healthos.deviceId';

/**
 * A random ID for this browser, sent at employee sign-in so the account stays tied to one device
 * (SRS §3.2). It identifies the browser only; no hardware details are read. If storage is
 * unavailable (private mode), a new ID is made each time and HR may need to reset the device.
 */
export function getDeviceId() {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

/** A readable label such as "Chrome on Android", for HR to recognise the device. */
export function getDeviceLabel(ua = navigator.userAgent) {
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Firefox\//.test(ua)
      ? 'Firefox'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'Browser';
  const os = /Android/.test(ua)
    ? 'Android'
    : /iPhone|iPad/.test(ua)
      ? 'iPhone/iPad'
      : /Windows/.test(ua)
        ? 'Windows'
        : /Mac OS X/.test(ua)
          ? 'Mac'
          : /Linux/.test(ua)
            ? 'Linux'
            : 'unknown device';
  return `${browser} on ${os}`;
}
