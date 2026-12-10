/**
 * FR-UI-008: open a listing URL outside the app.
 * In the browser a new tab is used; in the Windows app (Tauri) the system browser is asked via the
 * `open_external` command, because the webview does not open new windows on its own.
 */
type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

export function isHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function tauriInvoke(): Invoke | null {
  const host = window as unknown as { __TAURI__?: { core?: { invoke?: Invoke } }; __TAURI_INTERNALS__?: { invoke?: Invoke } };
  return host.__TAURI__?.core?.invoke || host.__TAURI_INTERNALS__?.invoke || null;
}

export function inDesktopApp(): boolean {
  return tauriInvoke() !== null;
}

export async function openExternal(url: string): Promise<boolean> {
  if (!isHttpUrl(url)) return false;
  const invoke = tauriInvoke();
  if (invoke) {
    try {
      await invoke('open_external', { url });
      return true;
    } catch {
      /* older desktop build without the command: try the webview below */
    }
  }
  window.open(url, '_blank', 'noopener,noreferrer');
  return true;
}
