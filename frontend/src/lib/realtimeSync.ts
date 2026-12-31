import { useEffect, useRef } from 'react';

export type RealtimeEntity = 'tours' | 'bookings' | 'employees' | 'costs' | 'all';

export interface RealtimeChangeEvent {
  entity: RealtimeEntity | string;
  action: string;
  id?: number;
  code?: string;
  ts?: number;
}

const EVENT_NAME = 'touros:data-changed';
let streamStarted = false;
let activeController: AbortController | null = null;
let reconnectTimer: number | null = null;

export function emitLocalDataChange(entity: RealtimeEntity, action = 'updated', detail: Record<string, any> = {}) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<RealtimeChangeEvent>(EVENT_NAME, {
      detail: { entity, action, ...detail, ts: Date.now() },
    })
  );
}

async function connectSseLoop() {
  if (typeof window === 'undefined') return;
  const token = localStorage.getItem('touros_token');
  if (!token) {
    streamStarted = false;
    return;
  }

  activeController?.abort();
  const controller = new AbortController();
  activeController = controller;

  try {
    const res = await fetch('/api/v1/events/stream', {
      method: 'GET',
      headers: {
        Accept: 'text/event-stream',
        Authorization: `Bearer ${token}`,
      },
      credentials: 'include',
      signal: controller.signal,
    });

    if (!res.ok || !res.body) {
      if (res.status === 401 || res.status === 403) {
        streamStarted = false;
        return;
      }
      throw new Error(`SSE status ${res.status}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let currentEvent = 'message';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) {
          currentEvent = 'message';
          continue;
        }
        if (line.startsWith('event:')) {
          currentEvent = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          const rawData = line.slice(5).trim();
          if (currentEvent === 'data_change' && rawData) {
            try {
              const payload = JSON.parse(rawData) as RealtimeChangeEvent;
              window.dispatchEvent(new CustomEvent<RealtimeChangeEvent>(EVENT_NAME, { detail: payload }));
            } catch (_) {}
          }
        }
      }
    }
  } catch (err: any) {
    if (err?.name === 'AbortError') return;
  }

  if (streamStarted && typeof window !== 'undefined' && localStorage.getItem('touros_token')) {
    if (reconnectTimer) window.clearTimeout(reconnectTimer);
    reconnectTimer = window.setTimeout(() => {
      connectSseLoop();
    }, 5000);
  }
}

export function ensureRealtimeConnected() {
  if (typeof window === 'undefined') return;
  if (streamStarted) return;
  if (!localStorage.getItem('touros_token')) return;
  streamStarted = true;
  connectSseLoop();
}

export function stopRealtimeConnection() {
  streamStarted = false;
  if (reconnectTimer) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  activeController?.abort();
  activeController = null;
}

/**
 * React hook: auto-refreshes a page's data whenever matching backend or local mutations occur
 * (no manual F5 needed). Debounced to prevent duplicate rapid calls.
 */
export function useRealtimeRefresh(
  entities: RealtimeEntity[],
  onRefresh: () => void,
  debounceMs = 300
) {
  const cbRef = useRef(onRefresh);
  cbRef.current = onRefresh;
  const entitiesKey = entities.join(',');

  useEffect(() => {
    ensureRealtimeConnected();
    let timer: number | null = null;
    let lastHiddenAt = 0;

    const trigger = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        cbRef.current();
      }, debounceMs);
    };

    const handleDataChange = (ev: Event) => {
      const detail = (ev as CustomEvent<RealtimeChangeEvent>).detail;
      const target = detail?.entity || 'all';
      if (target === 'all' || entities.includes('all') || entities.includes(target as RealtimeEntity)) {
        trigger();
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        lastHiddenAt = Date.now();
      } else if (document.visibilityState === 'visible') {
        ensureRealtimeConnected();
        if (lastHiddenAt && Date.now() - lastHiddenAt > 5000) {
          trigger();
        }
      }
    };

    window.addEventListener(EVENT_NAME, handleDataChange);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      if (timer) window.clearTimeout(timer);
      window.removeEventListener(EVENT_NAME, handleDataChange);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [entitiesKey, debounceMs]);
}
