export interface CitationItem {
  doc_id: string;
  title: string;
  section: string;
  access_level: string;
  snippet: string;
  score: number;
}

export interface ToolTraceItem {
  step: number;
  tool: string;
  args_preview?: Record<string, any>;
  latency_ms?: number;
  status?: 'ok' | 'denied' | 'error';
}

export const MAX_PROMPT_CHARS = 3000;

export interface HitlDraft {
  draft_id: string;
  action_type?: 'create_booking' | 'send_notification' | 'manage_tour' | string;
  tour_schedule_id: number | null;
  fields: Record<string, any>;
  missing_fields?: string[];
  warnings?: string[];
  requires_confirm?: boolean;
  summary?: string;
  existing_tour?: Record<string, any> | null;
  status?: string;
  expires_at?: string;
  expires_at_ms?: number;
  ttl_seconds?: number;
}

export interface MapPoint {
  id: string;
  label: string;
  role: 'origin' | 'destination' | string;
  lat: number;
  lng: number;
  elevation_m?: number;
  verified?: boolean;
  note?: string | null;
}

export interface MapData {
  type: 'route' | string;
  title: string;
  distance_km: number;
  distance_label: string;
  source: string;
  attribution: string;
  google_maps_url: string;
  public_safe?: boolean;
  points: MapPoint[];
  polyline: [number, number][];
}

export interface AuditLogItem {
  id: number;
  user_id: number | null;
  action: string;
  target_entity: string;
  target_id: string;
  new_values: Record<string, any>;
  created_at: string;
}

export interface NotificationLogItem {
  id: number;
  draft_id: string | null;
  channel: string;
  recipient_alias: string;
  mode: string;
  status: string;
  preview_masked: string;
  creator_id: number | null;
  creator_role: string | null;
  error_message: string | null;
  created_at: string;
}

export interface CacheInfo {
  hit: boolean;
  similarity: number;
  saved_cost_usd: number;
  mode?: string;
}

export interface DoneInfo {
  tokens_in?: number;
  tokens_out?: number;
  ttft_ms?: number;
  total_ms?: number;
  mode?: string;
  fallback_mode?: boolean;
  fallback_label?: string | null;
  fallback_reason?: string | null;
  intent_bucket?: string;
  security?: { blocked?: boolean; reason?: string; pii_redacted?: string[] };
  limit_info?: { max_prompt_chars?: number; remaining_rpm?: number; rpm_limit?: number } | null;
}

export interface DemoUserItem {
  id: number | null;
  full_name: string;
  role: string;
  scope: string;
  team_id?: number | null;
  level?: string;
  allowed_access_levels: string[];
  allowed_tools_count: number;
}

export interface MetricsSummary {
  total_requests: number;
  cache_hits: number;
  cache_hit_rate_pct: number;
  llm_calls_made: number;
  llm_calls_saved: number;
  api_calls_saved: number;
  tokens_in: number;
  tokens_out: number;
  estimated_cost_after_usd: number;
  estimated_cost_before_usd: number;
  estimated_cost_saved_usd: number;
  avg_ttft_ms: number;
  avg_total_ms: number;
}

export interface AiHealthInfo {
  ok: boolean;
  service: string;
  kb_files: number;
  kb_chunks: number;
  embeddings_cached: boolean;
  llm_mode: 'gemini_live' | 'fallback_no_key' | string;
  llm_model: string;
  embedding_model: string;
  storage_mode: string;
  semantic_cache_enabled: boolean;
}

export const AI_BASE_URL = '/api/v1/ai';

export function getAiBaseUrl(): string {
  return AI_BASE_URL;
}

function buildAuthHeaders(_demoMode?: boolean, accept?: string): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (accept) headers.Accept = accept;
  if (typeof localStorage !== 'undefined') {
    const token = localStorage.getItem('touros_token');
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function resolveChatEndpoint(
  endpoint: '/ai/chat' | '/ai/public/chat',
  demoMode?: boolean
): string {
  if (endpoint === '/ai/public/chat') return `${AI_BASE_URL}/public/chat`;
  return demoMode ? `${AI_BASE_URL}/demo/chat` : `${AI_BASE_URL}/chat`;
}

export interface AiStreamError {
  code?: string;
  message: string;
  retry_after_sec?: number;
  limit_type?: string;
  max_chars?: number;
  current_chars?: number;
}

export interface StreamHandlers {
  onToken?: (delta: string) => void;
  onCitation?: (cit: CitationItem) => void;
  onToolStart?: (step: ToolTraceItem) => void;
  onToolResult?: (step: ToolTraceItem) => void;
  onMapData?: (mapData: MapData) => void;
  onHitlDraft?: (draft: HitlDraft) => void;
  onCacheInfo?: (info: CacheInfo) => void;
  onDone?: (info: DoneInfo) => void;
  onError?: (err: AiStreamError) => void;
}

async function parseErrorResponse(res: Response): Promise<AiStreamError> {
  const txt = await res.text().catch(() => '');
  try {
    const parsed = JSON.parse(txt);
    return {
      code: parsed.code || String(res.status),
      message: parsed.message || txt || 'Không thể kết nối dịch vụ AI.',
      retry_after_sec: parsed.retry_after_sec,
      limit_type: parsed.limit_type,
      max_chars: parsed.max_chars,
      current_chars: parsed.current_chars,
    };
  } catch (_) {
    return {
      code: String(res.status),
      message: txt || 'Không thể kết nối dịch vụ AI.',
    };
  }
}

function dispatchJsonResult(data: any, handlers: StreamHandlers): void {
  if (data.cache_info) handlers.onCacheInfo?.(data.cache_info);
  for (const step of data.tool_trace || []) {
    handlers.onToolStart?.({ step: step.step, tool: step.tool, args_preview: step.args_preview });
    handlers.onToolResult?.({
      step: step.step,
      tool: step.tool,
      latency_ms: step.latency_ms,
      status: step.status,
    });
  }
  for (const cit of data.citations || []) {
    handlers.onCitation?.(cit);
  }
  if (data.answer) handlers.onToken?.(String(data.answer));
  if (data.map_data) handlers.onMapData?.(data.map_data);
  if (data.hitl_draft) handlers.onHitlDraft?.(data.hitl_draft);
  handlers.onDone?.({
    ...(data.usage || {}),
    mode: data.mode,
    fallback_mode: Boolean(data.fallback_mode),
    fallback_label: data.fallback_label || null,
    fallback_reason: data.fallback_reason || null,
    intent_bucket: data.intent_bucket,
    security: data.security,
  });
}

async function fetchNonStreamJson(
  url: string,
  payload: Record<string, any>,
  handlers: StreamHandlers,
  demoMode: boolean
): Promise<void> {
  const res = await fetch(url, {
    method: 'POST',
    headers: buildAuthHeaders(demoMode, 'application/json'),
    credentials: 'include',
    body: JSON.stringify({ ...payload, stream: false }),
  });

  if (!res.ok) {
    handlers.onError?.(await parseErrorResponse(res));
    return;
  }

  const body = await res.json();
  if (!body || body.success === false || !body.data) {
    handlers.onError?.({ message: body?.message || 'Phản hồi AI không hợp lệ.' });
    return;
  }
  dispatchJsonResult(body.data, handlers);
}

export async function streamAiChat(
  endpoint: '/ai/chat' | '/ai/public/chat',
  payload: {
    session_id?: string;
    message: string;
    role?: string;
    user_id?: number | null;
    team_id?: number | null;
    use_cache?: boolean;
    rag_mode?: string;
  },
  handlers: StreamHandlers,
  options?: { demoMode?: boolean; stream?: boolean; signal?: AbortSignal }
): Promise<void> {
  const demoMode = Boolean(options?.demoMode);
  const useStream = options?.stream !== false;
  const signal = options?.signal;
  const url = resolveChatEndpoint(endpoint, demoMode);

  if (!useStream) {
    try {
      await fetchNonStreamJson(url, payload, handlers, demoMode);
    } catch (e: any) {
      if (e?.name === 'AbortError') return;
      handlers.onError?.({ message: e?.message || 'Không thể kết nối dịch vụ AI.' });
    }
    return;
  }

  let receivedAnyToken = false;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: buildAuthHeaders(demoMode, 'text/event-stream, application/json'),
      credentials: 'include',
      body: JSON.stringify({ ...payload, stream: true }),
      signal,
    });

    if (!res.ok) {
      handlers.onError?.(await parseErrorResponse(res));
      return;
    }

    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const body = await res.json();
      if (!body || body.success === false || !body.data) {
        handlers.onError?.({ message: body?.message || 'Phản hồi AI không hợp lệ.' });
        return;
      }
      dispatchJsonResult(body.data, handlers);
      return;
    }

    if (!res.body) {
      await fetchNonStreamJson(url, payload, handlers, demoMode);
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const parts = buffer.split('\n\n');
      buffer = parts.pop() || '';

      for (const block of parts) {
        const lines = block.split('\n');
        let eventName = 'message';
        let dataStr = '';
        for (const line of lines) {
          if (line.startsWith('event:')) eventName = line.slice(6).trim();
          else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
        }
        if (!dataStr) continue;
        try {
          const data = JSON.parse(dataStr);
          if (eventName === 'token') {
            receivedAnyToken = true;
            handlers.onToken?.(data.delta || '');
          } else if (eventName === 'citation') handlers.onCitation?.(data);
          else if (eventName === 'tool_start') handlers.onToolStart?.(data);
          else if (eventName === 'tool_result') handlers.onToolResult?.(data);
          else if (eventName === 'map_data') handlers.onMapData?.(data);
          else if (eventName === 'hitl_draft') handlers.onHitlDraft?.(data);
          else if (eventName === 'cache_info') handlers.onCacheInfo?.(data);
          else if (eventName === 'done') handlers.onDone?.(data);
          else if (eventName === 'error') handlers.onError?.(data);
        } catch (_) {}
      }
    }

    // If SSE stream ended empty (e.g. proxy dropped/buffered stream), fallback once to non-stream JSON
    if (!receivedAnyToken && !buffer.trim()) {
      await fetchNonStreamJson(url, payload, handlers, demoMode);
    }
  } catch (e: any) {
    if (!receivedAnyToken) {
      try {
        await fetchNonStreamJson(url, payload, handlers, demoMode);
        return;
      } catch (fallbackErr: any) {
        handlers.onError?.({ message: fallbackErr?.message || e?.message || 'Không thể kết nối dịch vụ AI.' });
        return;
      }
    }
    handlers.onError?.({ message: e?.message || 'Luồng SSE bị gián đoạn.' });
  }
}

export async function confirmHitlDraft(
  draftId: string,
  body: { edited_fields?: Record<string, any>; edited_args?: Record<string, any>; role?: string; user_id?: number | null },
  options?: { demoMode?: boolean }
): Promise<any> {
  const demoMode = Boolean(options?.demoMode);
  const path = demoMode
    ? `${AI_BASE_URL}/demo/drafts/${encodeURIComponent(draftId)}/confirm`
    : `${AI_BASE_URL}/drafts/${encodeURIComponent(draftId)}/confirm`;

  const res = await fetch(path, {
    method: 'POST',
    headers: buildAuthHeaders(demoMode, 'application/json'),
    credentials: 'include',
    body: JSON.stringify({
      ...body,
      edited_args: body.edited_args || body.edited_fields || {},
    }),
  });
  const data = await res.json();
  if (!res.ok || data.success === false) {
    throw new Error(data.detail || data.message || 'Xác nhận thất bại');
  }
  return data.data;
}

export async function cancelHitlDraft(
  draftId: string,
  body: { role?: string; user_id?: number | null },
  options?: { demoMode?: boolean }
): Promise<any> {
  const demoMode = Boolean(options?.demoMode);
  const path = demoMode
    ? `${AI_BASE_URL}/demo/drafts/${encodeURIComponent(draftId)}/cancel`
    : `${AI_BASE_URL}/drafts/${encodeURIComponent(draftId)}/cancel`;

  const res = await fetch(path, {
    method: 'POST',
    headers: buildAuthHeaders(demoMode, 'application/json'),
    credentials: 'include',
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok || data.success === false) {
    throw new Error(data.detail || data.message || 'Hủy bản nháp thất bại');
  }
  return data.data;
}

export async function fetchAiHealth(): Promise<AiHealthInfo> {
  const res = await fetch(`${AI_BASE_URL}/health`, {
    credentials: 'include',
  });
  if (!res.ok) throw new Error('Failed to load AI health');
  return res.json();
}

export async function fetchDemoUsers(): Promise<DemoUserItem[]> {
  const res = await fetch(`${AI_BASE_URL}/demo-users`, {
    headers: buildAuthHeaders(true, 'application/json'),
    credentials: 'include',
  });
  if (!res.ok) throw new Error('Failed to load demo users');
  const data = await res.json();
  return data.data || [];
}

export async function fetchMetricsSummary(options?: { demoMode?: boolean }): Promise<MetricsSummary> {
  const demoMode = Boolean(options?.demoMode);
  const url = demoMode
    ? `${AI_BASE_URL}/demo/metrics`
    : `${AI_BASE_URL}/metrics/summary`;
  const res = await fetch(url, {
    headers: buildAuthHeaders(demoMode, 'application/json'),
    credentials: 'include',
  });
  if (!res.ok) throw new Error('Failed to load metrics');
  const data = await res.json();
  return data.data;
}

export async function fetchAuditLogs(params: {
  role?: string;
  action?: string;
  draftId?: string;
  limit?: number;
  demoMode?: boolean;
}): Promise<AuditLogItem[]> {
  const qs = new URLSearchParams();
  if (params.demoMode && params.role) qs.set('role', params.role);
  if (params.action) qs.set('action', params.action);
  if (params.draftId) qs.set('draft_id', params.draftId);
  if (params.limit) qs.set('limit', String(params.limit));
  const url = params.demoMode
    ? `${AI_BASE_URL}/demo/audit-logs?${qs.toString()}`
    : `${AI_BASE_URL}/audit-logs?${qs.toString()}`;
  const res = await fetch(url, {
    headers: buildAuthHeaders(params.demoMode, 'application/json'),
    credentials: 'include',
  });
  const data = await res.json();
  if (!res.ok || data.success === false) {
    throw new Error(data.message || 'Không thể tải Audit Log.');
  }
  return data.data || [];
}

export async function fetchNotifications(params: {
  role?: string;
  draftId?: string;
  limit?: number;
  demoMode?: boolean;
}): Promise<{ notify_mode: string; items: NotificationLogItem[] }> {
  const qs = new URLSearchParams();
  if (params.demoMode && params.role) qs.set('role', params.role);
  if (params.draftId) qs.set('draft_id', params.draftId);
  if (params.limit) qs.set('limit', String(params.limit));
  const url = params.demoMode
    ? `${AI_BASE_URL}/demo/notifications?${qs.toString()}`
    : `${AI_BASE_URL}/notifications?${qs.toString()}`;
  const res = await fetch(url, {
    headers: buildAuthHeaders(params.demoMode, 'application/json'),
    credentials: 'include',
  });
  const data = await res.json();
  if (!res.ok || data.success === false) {
    throw new Error(data.message || 'Không thể tải lịch sử thông báo.');
  }
  return { notify_mode: data.notify_mode || 'dry_run', items: data.data || [] };
}
