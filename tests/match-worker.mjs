import { readFileSync } from "node:fs";
import vm from "node:vm";

// The editor and summary share a worker queue. Deliver storage notifications
// before the reply, as Chrome can do when two pages have the same match open.
export function matchWorker(storage, notify = () => {}) {
  const listeners = [];
  let rejectNext = false;
  const read = file => readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  const worker = vm.createContext({ URL,
    chrome: {
      runtime: { onConnect: { addListener() {} }, onMessage: { addListener(listener) { listeners.push(listener); } } },
      storage: { local: { get: async () => structuredClone(storage), set: async value => {
        if (rejectNext) { rejectNext = false; throw Error("QUOTA_BYTES quota exceeded"); }
        Object.assign(storage, structuredClone(value));
        notify({ bvState: { newValue: structuredClone(storage.bvState) } }, "local");
      } } }
    },
    importScripts(...files) {
      for (const file of files) vm.runInContext(read(file.replace("../common/", "extension/common/").replace(/^\.\.\//, "")), worker);
    }
  });
  vm.runInContext(read("extension/background/service-worker.js"), worker);
  function send(message) {
    return new Promise((resolve, reject) => {
      if (!listeners.some(listener => listener(structuredClone(message), {}, resolve))) reject(Error("Message not handled"));
    });
  }
  return { send, failNext() { rejectNext = true; } };
}
