// Only observe a live view instance, never all canvases or all Bases views.
type Listener = () => void;
const watched = new WeakMap<object, Map<string, Set<Listener>>>();
export function watch(target: object, key: string, listener: Listener) {
  const object = target as Record<string, unknown>;
  const original = object[key];
  if (typeof original !== 'function') return () => {};
  const map = watched.get(target) ?? new Map<string, Set<Listener>>();
  watched.set(target, map);
  let set = map.get(key);
  if (!set) {
    set = new Set();
    map.set(key, set);
    const own = Object.getOwnPropertyDescriptor(target, key);
    const wrapper = function (this: unknown, ...args: unknown[]) {
      const result = original.apply(this, args);
      set?.forEach((fn) => fn());
      return result;
    };
    object[key] = wrapper;

    cleanup.set(set, () => {
      map.delete(key);
      if (object[key] !== wrapper) return;
      if (own) Object.defineProperty(target, key, own);
      else delete object[key];
    });
  }
  const callbacks = set;
  callbacks.add(listener);
  return () => {
    if (callbacks.delete(listener) && !callbacks.size) cleanup.get(callbacks)?.();
  };
}
const cleanup = new WeakMap<Set<Listener>, Listener>();
