# Patricia and Rodent IV for the browser

These files build two C++ chess engines into WebAssembly workers for the app:

- [Patricia 5.1](https://github.com/Adam-Kulju/Patricia) by Adam Kulju (MIT)
- [Rodent IV 0.33](https://github.com/nescitus/rodent-iv) by Pawel Koziol and Bernhard C. Maerz (GPL-3.0)

The output goes to `HumanChess/web/patricia` and `HumanChess/web/rodent`. Those built files are committed, so you only need this to update them.

## Build

You need git, python3 and [Emscripten](https://emscripten.org/docs/getting_started/downloads.html). The build was tested with Emscripten 7.0.5.

```sh
source <your emsdk folder>/emsdk_env.sh
tools/engines/build.sh            # works in a new temporary folder
tools/engines/build.sh ~/eng      # or in a folder you choose, reused next time
```

The script does four things:

1. Clones both engines at pinned commits.
2. Applies `port.py`.
3. Compiles with `em++`.
4. Copies the `.js`, `.wasm` and licence files into the app.

Building from the same commits with the same Emscripten version gives the same `.wasm` files. If the files change, bump `VERSION` in `HumanChess/web/sw.js`.

## What changes for the browser

Each engine runs on one thread inside a web worker.

- **Input:** the page sends UCI commands one line at a time with `postMessage`.
- **Command handling:** `worker-pre.js` passes each line to the engine's exported `command()` function.
- **Output:** the engine's printed lines go back to the page.
- **Commands sent early:** any command that arrives before the engine has started waits until `main()` has run.

`port.py` makes small, checked edits to each engine's source. Each edit has to match exactly once, or the script stops.

**Patricia:**
- The body of the UCI loop becomes `uci_command()`, which handles one line.
- Searches run directly, not on a separate thread.
- The networks are built in with `#embed`, not `incbin`.
- Its NNUE vector code gets a WebAssembly SIMD128 version, so its network runs on vector instructions in the browser too.

`patricia_web.cpp` is the entry point that the page calls.

**Rodent IV:**
- Builds without threads.
- Never checks for input during a search.
- Skips the console loop.
- Adds a `command()` entry point that holds the body of the UCI loop.
- Reads its personality files from `/rodent/personalities`, which are built into the `.wasm` file.

Its opening books (about 30 MB) are left out, and the app turns `UseBook` off.

## Checks

- **Search:** each build's `bench` gives the same node count as a native build of the same source. For Patricia that is 3,718,138 nodes; for Rodent, 1,647.
- **In the app:** both were tested in headless Chrome (playing, taking back mid-search, offering draws, analysing, and Match) and in WebKit, the engine Safari and the Mac app use (searching at a skill level, with a personality and at full strength, then analysing). In both browsers Patricia searches about 3 million positions a second and Rodent 2 to 2.5 million, on an Apple-silicon Mac.

**Stopping a search:** because the search runs on the worker's own thread, a `stop` command cannot reach the engine until the search ends. The app stops a search by ending the worker and starting a new one. See `slow` in `HumanChess/web/sf.js`.
