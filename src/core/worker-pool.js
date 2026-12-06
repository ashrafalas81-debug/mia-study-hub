// ==================== CORE: PARALLEL MULTI-LANE WORKER POOL WITH AUTO-SPLIT & BACKOFF ====================

export async function runPool(tasks, lanes, worker, { signal, onEvent = () => {}, maxAttempts = 3 } = {}) {
  const queue = tasks.map((t, i) => ({ t, i, attempts: 0, triedLanes: new Set() }));
  const results = new Array(tasks.length);
  const st = lanes.map((l, order) => ({
    order, ...l, active: 0, limit: l.concurrency,
    pausedUntil: 0, dead: false, okStreak: 0, failStreak: 0
  }));

  return await new Promise(resolve => {
    let finished = 0, settled = false, timer = null;
    const done = () => {
      if (!settled && finished === results.length) {
        settled = true;
        clearTimeout(timer);
        resolve(results);
      }
    };
    const fail = (item, error) => { results[item.i] = { error }; finished++; };
    const pick = item => {
      const now = Date.now();
      const usable = st.filter(l => !l.dead && (!l.accepts || l.accepts(item.t)));
      if (!usable.length) return "none";
      const primaryAlive = usable.some(l => !l.reserve);
      const openPrimary = usable.some(l => !l.reserve && l.active < l.limit && l.pausedUntil <= now);
      const allowed = usable.filter(l => !l.reserve || !primaryAlive || item.triedLanes.size > 0 || !openPrimary);
      const open = allowed.filter(l => l.active < l.limit && l.pausedUntil <= now);
      if (!open.length) return null;
      open.sort((a, b) => (item.triedLanes.has(a.id) - item.triedLanes.has(b.id)) || (a.active / a.limit - b.active / b.limit) || (a.order - b.order));
      return open[0];
    };
    const pump = () => {
      if (settled) return;
      if (signal?.aborted) { for (const q of queue.splice(0)) fail(q, { code: "aborted" }); done(); return; }
      if (!st.some(l => !l.dead)) { for (const q of queue.splice(0)) fail(q, q.lastError || { code: "no_lane" }); done(); return; }
      let dispatched = true;
      while (dispatched) {
        dispatched = false;
        for (let qi = 0; qi < queue.length; qi++) {
          const item = queue[qi], lane = pick(item);
          if (lane === "none") {
            if (item.t.vision && st.some(l => !l.dead && !l.vision)) {
              item.t.vision = false; item.t.forceTextOnly = true; dispatched = true; continue;
            }
            queue.splice(qi, 1); fail(item, item.lastError || { code: "no_lane" });
            done(); qi--; dispatched = true; continue;
          }
          if (!lane) continue;
          queue.splice(qi, 1); lane.active++; item.attempts++;
          onEvent({ type: "start", index: item.i, lane: lane.id, attempt: item.attempts });
          Promise.resolve().then(() => worker(item.t, lane, item.attempts)).then(res => {
            lane.active--; lane.okStreak++; lane.failStreak = 0;
            if (lane.okStreak >= 2 && lane.limit < lane.concurrency) { lane.limit++; lane.okStreak = 0; }
            results[item.i] = res; finished++; done(); pump();
          }, err => {
            lane.active--; lane.okStreak = 0; lane.failStreak++;
            const code = err?.code || "server";
            item.lastError = { code, status: err?.status, detail: err?.detail, message: err?.message, provider: lane.provider };
            if (code === "aborted" || signal?.aborted) { fail(item, item.lastError); done(); pump(); return; }
            if (["invalid_key", "no_credit", "model"].includes(code)) lane.dead = true;
            if (code === "rate_limit") { lane.limit = Math.max(2, Math.floor(lane.limit / 2)); lane.pausedUntil = Date.now() + Math.min(4000, (err.retryAfter || 2) * 1000); }
            if (["server", "timeout", "network", "bad_output"].includes(code)) lane.pausedUntil = Date.now() + 500;
            item.triedLanes.add(lane.id);
            if (["bad_output", "timeout"].includes(code) && item.t.batch && item.t.batch.length > 1 && item.attempts >= 1) {
              const subs = item.t.batch.map(p => ({ batch: [p], vision: !!p.needsVision && !item.t.forceTextOnly }));
              onEvent({ type: "split", index: item.i, count: subs.length, code });
              results[item.i] = { split: true }; finished++;
              for (const sub of subs) {
                const ni = results.length; results.push(undefined);
                queue.push({ t: sub, i: ni, attempts: 0, triedLanes: new Set() });
              }
            } else if (item.attempts >= maxAttempts) {
              fail(item, item.lastError);
            } else {
              onEvent({ type: "retry", index: item.i, lane: lane.id, code, status: err?.status, attempt: item.attempts });
              queue.push(item);
            }
            done(); pump();
          });
          dispatched = true; break;
        }
      }
      if (queue.length && !settled) { clearTimeout(timer); timer = setTimeout(pump, 150); }
    };
    signal?.addEventListener?.("abort", pump, { once: true });
    pump(); if (!tasks.length) done();
  });
}
