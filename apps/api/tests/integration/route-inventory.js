import Router from 'router';

/**
 * Records the mount path of every `router.use(path, ...)` so the full path of each route can be
 * listed at runtime (Express 5 does not keep it). Call before the app is created.
 */
export function recordMountPaths() {
  const proto = Router.prototype;
  if (proto.__recordsMounts) return;
  const original = proto.use;
  proto.use = function use(...args) {
    const path = typeof args[0] === 'string' ? args[0] : '/';
    const before = this.stack.length;
    const result = original.apply(this, args);
    for (let i = before; i < this.stack.length; i++) this.stack[i].__mountPath = path;
    return result;
  };
  proto.__recordsMounts = true;
}

const join = (a, b) => `${a}/${b}`.replace(/\/+/g, '/').replace(/(.)\/$/, '$1');

/** Every route of the app as { method, path, guards: [middleware names on the route] }. */
export function listRoutes(app) {
  const out = [];
  const walk = (stack, prefix, chain, chainHandles = []) => {
    let mountChain = [...chain];
    let mountChainHandles = [...chainHandles];
    for (const layer of stack) {
      if (layer.route) {
        for (const method of Object.keys(layer.route.methods)) {
          if (method === '_all') continue;
          const handles = [...mountChainHandles, ...layer.route.stack.map((s) => s.handle)];
          out.push({
            method: method.toUpperCase(),
            path: join(prefix, layer.route.path),
            guards: [
              ...mountChain,
              ...layer.route.stack.map((s) => s.handle.permission ?? s.handle.name).filter(Boolean),
            ],
            anyOf: handles.find((h) => h.anyOf)?.anyOf ?? null,
          });
        }
      } else if (layer.handle?.stack) {
        walk(
          layer.handle.stack,
          join(prefix, layer.__mountPath ?? '/'),
          mountChain,
          mountChainHandles,
        );
      } else if (layer.__mountPath !== undefined) {
        // Middleware mounted on a path (e.g. authenticate) guards the routers mounted after it.
        mountChain = [...mountChain, layer.handle.permission ?? layer.handle.name ?? 'anonymous'];
        mountChainHandles = [...mountChainHandles, layer.handle];
      }
    }
  };
  walk(app.router.stack, '', []);
  // The same route mounted twice (e.g. /mgt alias) is listed once per path.
  return out;
}
