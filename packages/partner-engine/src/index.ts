import { bitlabs } from "./adapters/bitlabs.js";
import { configurable, internal, sandbox } from "./adapters/configurable.js";
import { cpx } from "./adapters/cpx.js";
import { adgem, lootably, torox } from "./adapters/networks.js";
import type { PartnerAdapter } from "./types.js";

export * from "./types.js";
export { hmac, md5, sha1, sha256 } from "./helpers.js";

const ADAPTERS: readonly PartnerAdapter[] = [bitlabs, cpx, adgem, torox, lootably, configurable, internal];

export interface AdapterRegistry {
  get(key: string): PartnerAdapter;
  list(): PartnerAdapter[];
}

/** Le bac à sable n'existe tout simplement pas lorsque « allowSandbox » est faux. */
export function createAdapterRegistry(options: { allowSandbox: boolean }): AdapterRegistry {
  const adapters = new Map(ADAPTERS.map((adapter) => [adapter.key, adapter]));
  if (options.allowSandbox) adapters.set(sandbox.key, sandbox);
  return {
    get(key) {
      const adapter = adapters.get(key);
      if (!adapter) throw new Error(`Adaptateur « ${key} » inconnu ou interdit dans cet environnement`);
      return adapter;
    },
    list: () => [...adapters.values()],
  };
}
