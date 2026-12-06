// ==================== CENTRAL APP STATE & CROSS-TOOL ACTION REGISTRY ====================

export const appState = {
  picked: null,
  current: null,
  toolAbort: null,
  range: { total: 1, chunkSize: 0, from: 1, to: 1 }
};

export function createToolAbortController() {
  appState.toolAbort = new AbortController();
  return appState.toolAbort;
}

export function abortActiveTool() {
  if (appState.toolAbort) {
    try { appState.toolAbort.abort(); } catch {}
    appState.toolAbort = null;
  }
}
