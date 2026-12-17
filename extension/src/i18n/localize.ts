// Translations for the structured string tables (nested objects and lists, such as CONNECTION). Only modules in lazy
// chunks use it; the startup scripts' tables look their strings up inline (bundle budget).

/** Every string in `value`, by its dotted path under `prefix` (`CONNECTION.modes.personal.name`; lists by index; an
 * empty prefix: the keys themselves, for a flat table read without a `t()`). */
export function flatten(prefix: string, value: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (path: string, v: unknown) => {
    if (typeof v === "string") out[path] = v;
    else if (typeof v === "object" && v !== null) for (const [k, x] of Object.entries(v)) walk(path ? `${path}.${k}` : k, x);
  };
  walk(prefix, value);
  return out;
}

/**
 * A live view of `value` in the page's language: each string is looked up when it is read, so a table defined
 * before the translation loaded still reads translated. A string without a translation reads as `value`'s own.
 */
export function localize<T extends object>(fileId: string, prefix: string, value: T): T {
  return new Proxy(value, {
    get(target, key, receiver) {
      const v: unknown = Reflect.get(target, key, receiver);
      if (typeof key !== "string") return v;
      const path = prefix ? `${prefix}.${key}` : key;
      if (typeof v === "string") return globalThis.__bmStrings?.[fileId]?.[path] ?? v;
      return typeof v === "object" && v !== null ? localize(fileId, path, v) : v;
    },
  });
}
