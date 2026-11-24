/** Set when a session ends without the user signing out (expired, or the demo was refreshed). */
const ENDED_KEY = 'suntek.sessionEnded';
export function markSessionEnded() {
  try {
    sessionStorage.setItem(ENDED_KEY, '1');
  } catch {
    // private mode: the sign-in page simply shows no message
  }
}
/** Reads and clears the flag. */
export function takeSessionEnded() {
  try {
    const ended = sessionStorage.getItem(ENDED_KEY) === '1';
    sessionStorage.removeItem(ENDED_KEY);
    return ended;
  } catch {
    return false;
  }
}
