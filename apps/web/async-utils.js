// Use for read-only requests so a stalled connection cannot leave a page
// showing a loading message indefinitely. Timed-out reads are ignored.
export function withReadDeadline(task, label, timeoutMs = 15000) {
  let timer;
  return Promise.race([
    Promise.resolve(task),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} is taking too long to respond. Check your connection, then retry.`)), timeoutMs);
    }),
  ]).finally(() => clearTimeout(timer));
}

const hasAuthFailure = (result) => {
  const rows = Array.isArray(result) ? result : [result];
  return rows.some(({ error } = {}) => error && (
    error.status === 401 || error.status === 403 || error.code === '42501'
  ));
};

// A page can wake from sleep with an expired or not-yet-restored access token.
// Refresh once, then retry the same reads so transient 401s do not strand a panel.
export async function withSessionRetry(supabase, request, label) {
  const firstResult = await withReadDeadline(request(), label);
  if (!hasAuthFailure(firstResult)) return firstResult;
  try {
    const refreshed = await withReadDeadline(supabase.auth.refreshSession(), `${label} session refresh`);
    if (refreshed.error || !refreshed.data.session) return firstResult;
    return await withReadDeadline(request(), `${label} retry`);
  } catch {
    return firstResult;
  }
}
