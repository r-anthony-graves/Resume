export function createLimiter({ max = 5, windowMs = 3_600_000, now = Date.now, maxKeys = 5000 } = {}) {
  const hits = new Map();
  function prune(t) {
    for (const [k, list] of hits) {
      if (!list.some((x) => t - x < windowMs)) hits.delete(k);
    }
  }
  return {
    allow(key) {
      const t = now();
      if (hits.size >= maxKeys) prune(t);
      const recent = (hits.get(key) ?? []).filter((x) => t - x < windowMs);
      if (recent.length >= max) { hits.set(key, recent); return false; }
      recent.push(t);
      hits.set(key, recent);
      return true;
    },
    size: () => hits.size,
  };
}
