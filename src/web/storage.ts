/** Small conveniences kept in this browser. Storage can be blocked, so failures are ignored. */
const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const write = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private browsing or a full disk. Nothing important is lost.
  }
};

export const remembered = {
  lastKey: () => read('lastInspectKey'),
  setLastKey: (key: string) => write('lastInspectKey', key),
  replayUrl: () => read('replayUrl') ?? '',
  setReplayUrl: (url: string) => write('replayUrl', url),
};
