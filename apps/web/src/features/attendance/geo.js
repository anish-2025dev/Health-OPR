/** Reads the phone's location in high-accuracy mode. */
export function getPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(
        new Error(
          'This browser cannot share its location. Use the phone browser (Chrome or Safari).',
        ),
      );
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        }),
      (err) =>
        reject(
          new Error(
            err.code === 1
              ? 'Location permission is blocked. Allow location for this site in your browser settings, then try again.'
              : 'Could not get your location. Make sure location is on and try again.',
          ),
        ),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  });
}

/** The geofence refusal with distance and accuracy, for the attendance error message. */
export function geofenceMessage(err) {
  const d = err.details;
  const extra =
    d && d.distanceM !== null && d.distanceM !== undefined
      ? ` (you are about ${Math.round(d.distanceM)} m away; allowed ${d.radiusM} m${d.accuracyM ? `, location accuracy ±${Math.round(d.accuracyM)} m` : ''})`
      : d?.accuracyM
        ? ` (location accuracy ±${Math.round(d.accuracyM)} m; needs ${d.radiusM} m or better)`
        : '';
  return `${err.message}${extra}`;
}
