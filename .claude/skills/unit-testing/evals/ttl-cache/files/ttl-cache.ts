export function createTtlCache<T>(load: (key: string) => Promise<T>, ttlMs: number) {
  const entries = new Map<string, { value: T; expiresAt: number }>();
  return {
    async get(key: string): Promise<T> {
      const hit = entries.get(key);
      if (hit && hit.expiresAt > Date.now()) return hit.value;
      const value = await load(key);
      entries.set(key, { value, expiresAt: Date.now() + ttlMs });
      return value;
    },
    clear(): void {
      entries.clear();
    },
  };
}
