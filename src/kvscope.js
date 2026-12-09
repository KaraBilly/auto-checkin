/**
 * 把一个共享 KV 包成带前缀的视图，各平台互不越界。
 * 平台模块只认 env.<PLATFORM>_KV，这里负责把前缀拼上。
 */

export function kvScope(kv, prefix) {
  const strip = (keys) => (keys || []).map((x) => ({ ...x, name: String(x.name).slice(prefix.length) }));
  return {
    async get(k, o) {
      return kv.get(prefix + k, o);
    },
    async put(k, v, o) {
      return kv.put(prefix + k, v, o);
    },
    async delete(k) {
      return kv.delete(prefix + k);
    },
    async list(o = {}) {
      const r = await kv.list({ ...o, prefix: prefix + (o.prefix || '') });
      return { ...r, keys: strip(r.keys) };
    },
  };
}

export function kvFor(env, prefix) {
  if (env.KV) return kvScope(env.KV, prefix);
  throw new Error('未配置 KV：检查 DATA_DIR 是否可写');
}
