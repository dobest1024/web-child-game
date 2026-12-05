import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";

test("blocked session storage does not prevent joining, welcome, heartbeat or leaving", async () => {
  const sockets = [], statuses = [], welcomes = [];
  const timers = new Map();
  let timerId = 0;
  class Socket {
    static OPEN = 1;
    readyState = 1;
    listeners = {};
    sent = [];
    constructor() { sockets.push(this); }
    addEventListener(type, fn) { this.listeners[type] = fn; }
    send(raw) { this.sent.push(JSON.parse(raw)); }
    close() { this.readyState = 3; }
  }
  const scope = {
    WebSocket: Socket, URL,
    location: { href: "http://localhost/huang/", protocol: "http:" },
    sessionStorage: {
      setItem() { throw new Error("storage blocked"); },
      removeItem() { throw new Error("storage blocked"); },
    },
    setTimeout(fn) { timers.set(++timerId, fn); return timerId; },
    clearTimeout: id => timers.delete(id),
    setInterval(fn) { timers.set(++timerId, fn); return timerId; },
    clearInterval: id => timers.delete(id),
    callbacks: {
      onStatus: status => statuses.push(status),
      onWelcome: data => welcomes.push(data),
      onError() {}, onState() {}, onPing() {},
    },
  };
  vm.createContext(scope);
  const source = await readFile(new URL("../src/network.js", import.meta.url), "utf8");
  vm.runInContext(source.replace("export class Connection", "class Connection"), scope);
  vm.runInContext('const connection = new Connection(callbacks); connection.join("ABC234", "小骑士")', scope);
  sockets[0].listeners.message({ data: JSON.stringify({ type: "welcome", token: "test-token" }) });
  assert.equal(welcomes.length, 1);
  assert.equal(statuses.at(-1), "connected");
  assert.equal(sockets[0].sent[0].type, "ping");
  vm.runInContext("connection.leave()", scope);
  assert.equal(sockets[0].readyState, 3);
  assert.equal(timers.size, 0);
});
