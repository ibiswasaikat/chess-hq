// Runs before the engine's Emscripten code in its web worker. UCI commands arrive as messages, one line each, and
// go to the engine's exported command(); everything the engine prints goes back as a message, one line each.
// A search runs to the end before the next message is read, so the app stops one by ending the worker.
var Module = typeof Module != 'undefined' ? Module : {};
(() => {
  const waiting = [];
  let ready = false;
  const run = line => Module.ccall('command', null, ['string'], [line]);
  Module.print = line => postMessage(line);
  Module.printErr = line => console.warn(line);
  // After main(), where an engine may set itself up (Emscripten calls onRuntimeInitialized before main).
  Module.postRun = [() => { ready = true; for (const line of waiting.splice(0)) run(line); }];
  self.onmessage = e => { const line = String(e.data); if (ready) run(line); else waiting.push(line); };
})();
