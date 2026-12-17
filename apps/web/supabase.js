import { createClient } from '@supabase/supabase-js';

const config = {
  url: import.meta.env.VITE_SUPABASE_URL?.trim(),
  key: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim(),
};

export const isConfigured = Boolean(config.url && config.key);

// Bound stalled API requests so dashboards can render their existing retry/error
// states instead of leaving a section on “Loading…” indefinitely.
const requestTimeoutMs = 30_000;
const fetchWithTimeout = async (input, init = {}) => {
  const controller = new AbortController();
  const requestSignal = init.signal || (typeof Request !== 'undefined' && input instanceof Request ? input.signal : null);
  const abortFromRequest = () => controller.abort(requestSignal?.reason);
  if (requestSignal?.aborted) abortFromRequest();
  else requestSignal?.addEventListener('abort', abortFromRequest, { once: true });
  const timeout = setTimeout(() => {
    controller.abort(new DOMException('HASHTAG service timed out. Check your connection and retry.', 'TimeoutError'));
  }, requestTimeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted) throw controller.signal.reason || error;
    throw error;
  } finally {
    clearTimeout(timeout);
    requestSignal?.removeEventListener('abort', abortFromRequest);
  }
};

export const supabase = isConfigured
  ? createClient(config.url, config.key, {
      auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true },
      global: { fetch: fetchWithTimeout },
    })
  : null;
