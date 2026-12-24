export class EventEmitter {
  constructor() { this._events = new Map(); }
  on(name, fn) {
    let list = this._events.get(name);
    if (!list) { list = []; this._events.set(name, list); }
    list.push(fn);
    return this;
  }
  once(name, fn) {
    const wrap = (...args) => { this.off(name, wrap); fn(...args); };
    return this.on(name, wrap);
  }
  off(name, fn) {
    const list = this._events.get(name);
    if (!list) return this;
    const idx = list.indexOf(fn);
    if (idx >= 0) list.splice(idx, 1);
    return this;
  }
  emit(name, ...args) {
    const list = this._events.get(name);
    if (!list || !list.length) return false;
    for (const fn of [...list]) fn(...args);
    return true;
  }
  removeAllListeners(name) {
    if (name === undefined) this._events.clear();
    else this._events.delete(name);
    return this;
  }
}

export default EventEmitter;
