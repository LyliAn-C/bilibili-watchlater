// A tab retains only a random seed and numeric position across full-page navigation.
const storageKey = 'bwlo:random-position';

function hash(text, seed) {
  let result = seed;
  for (const char of text) result = Math.imul(result ^ char.charCodeAt(0), 16777619);
  return result >>> 0;
}

export class RandomTraversal {
  #store;
  #state;

  constructor(store, seed = () => crypto.getRandomValues(new Uint32Array(1))[0]) {
    this.#store = store;
    this.seed = seed;
    try {
      this.#state = JSON.parse(store.getItem(storageKey));
    } catch {
      this.#state = null;
    }
  }

  #save(value) {
    this.#state = value;
    try {
      if (value) this.#store.setItem(storageKey, JSON.stringify(value));
      else this.#store.removeItem(storageKey);
    } catch {
      // In-memory traversal still works when browser storage is unavailable.
    }
  }

  reset() {
    if (this.#state) this.#save(null);
  }

  next(ids, current, scope) {
    if (!ids.length) return null;
    const old = this.#state;
    const seed = Number.isSafeInteger(old?.seed) ? old.seed : this.seed();
    const fingerprint = hash(`${scope}:${ids.join(',')}`, seed);
    const order = [...ids].sort((a, b) => hash(a, seed) - hash(b, seed) || a.localeCompare(b));
    const index = order.indexOf(current);
    const continuing = old?.fingerprint === fingerprint && Number.isInteger(old.next) &&
      old.next === index && index >= 0 && Number.isInteger(old.remaining) &&
      old.remaining >= 0 && old.remaining < order.length;
    const remaining = continuing ? old.remaining : order.length - Number(index >= 0);
    if (remaining === 0) return null;
    const next = (index + 1) % order.length;
    this.#save({ seed, fingerprint, next, remaining: remaining - 1 });
    return order[next];
  }
}
