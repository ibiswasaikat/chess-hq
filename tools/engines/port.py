# Makes an engine's source build for a browser worker with Emscripten: one UCI command at a time, searching on the
# worker's own thread (no threads, so it runs without the cross-origin headers GitHub Pages can't send).
#   python3 -I port.py patricia <source dir>     (engine/src inside Patricia's repository)
#   python3 -I port.py rodent <source dir>       (sources/src inside Rodent IV's repository)
# Each change checks that the text it replaces is there exactly once, so a newer version that moved things fails
# loudly instead of building something wrong.
import os, sys


def edit(path, old, new):
    s = open(path, encoding='utf-8').read()
    n = s.count(old)
    if n != 1:
        sys.exit(f'{path}: expected the text once, found it {n} times:\n{old[:200]}')
    open(path, 'w', encoding='utf-8').write(s.replace(old, new))


def block(s, start):
    """The text between the { that ends `start` and its matching }."""
    i = s.index(start) + len(start)
    depth = 1
    for j in range(i, len(s)):
        depth += {'{': 1, '}': -1}.get(s[j], 0)
        if depth == 0:
            return s[i:j]
    sys.exit('no matching brace after ' + start)


def patricia(src):
    uci, nnue = os.path.join(src, 'uci.h'), os.path.join(src, 'nnue.h')
    # Search on this thread instead of starting one.
    edit(uci, 'void run_thread(Position &position, ThreadInfo &thread_info, std::thread &s) {\n',
         'void run_thread(Position &position, ThreadInfo &thread_info, std::thread &s) {\n'
         '#ifdef __EMSCRIPTEN__\n'
         '  if (thread_info.is_human) search_human(position, thread_info);\n'
         '  else search_position(position, thread_info, TT);\n'
         '  return;\n'
         '#endif\n')
    # The body of the input loop, as a function for one command. Its `continue`s leave the do-while(false).
    s = open(uci, encoding='utf-8').read()
    body = block(s, 'while (getline(std::cin, input)) {')
    s += ('\n#ifdef __EMSCRIPTEN__\n'
          'inline void uci_command(ThreadInfo &thread_info, Position &position, const std::string &input) {\n'
          '  static std::thread s;\n'
          '  do {' + body + '} while (false);\n'
          '}\n'
          '#endif\n')
    open(uci, 'w', encoding='utf-8').write(s)
    # The three networks as byte arrays (#embed), since WebAssembly has no .incbin.
    edit(nnue, 'INCBIN(nnue, "nets/fingolfin.nnue");\nINCBIN(nnue2, "nets/finarfin.nnue");\nINCBIN(nnue3, "nets/feanor.nnue");\n',
         '#ifdef __EMSCRIPTEN__\n'
         'alignas(64) static const unsigned char g_nnueData[] = {\n#embed "../nets/fingolfin.nnue"\n};\n'
         'alignas(64) static const unsigned char g_nnue2Data[] = {\n#embed "../nets/finarfin.nnue"\n};\n'
         'alignas(64) static const unsigned char g_nnue3Data[] = {\n#embed "../nets/feanor.nnue"\n};\n'
         '#else\n'
         'INCBIN(nnue, "nets/fingolfin.nnue");\nINCBIN(nnue2, "nets/finarfin.nnue");\nINCBIN(nnue3, "nets/feanor.nnue");\n'
         '#endif\n')
    # The network's vector maths in WebAssembly SIMD: 8 lanes of 16 bits, beside Patricia's AVX2 and AVX-512 versions.
    edit(nnue, '#else\n#define PATRICIA_NNUE_SIMD 0\n#endif\n', '''#elif defined(__wasm_simd128__)
#include <wasm_simd128.h>
#define PATRICIA_NNUE_SIMD 1
using NnueVec = v128_t;
inline constexpr size_t NNUE_VEC_WIDTH = 8;
[[nodiscard]] NNUE_INLINE NnueVec nnue_load(const int16_t *p) noexcept { return wasm_v128_load(p); }
NNUE_INLINE void nnue_store(int16_t *p, NnueVec v) noexcept { wasm_v128_store(p, v); }
[[nodiscard]] NNUE_INLINE NnueVec nnue_sadd16(NnueVec a, NnueVec b) noexcept { return wasm_i16x8_add_sat(a, b); }
[[nodiscard]] NNUE_INLINE NnueVec nnue_ssub16(NnueVec a, NnueVec b) noexcept { return wasm_i16x8_sub_sat(a, b); }
[[nodiscard]] NNUE_INLINE NnueVec nnue_clamp16(NnueVec v, NnueVec lo, NnueVec hi) noexcept {
  return wasm_i16x8_min(wasm_i16x8_max(v, lo), hi);
}
[[nodiscard]] NNUE_INLINE NnueVec nnue_mullo16(NnueVec a, NnueVec b) noexcept { return wasm_i16x8_mul(a, b); }
[[nodiscard]] NNUE_INLINE NnueVec nnue_set1_16(int16_t x) noexcept { return wasm_i16x8_splat(x); }
[[nodiscard]] NNUE_INLINE NnueVec nnue_zero() noexcept { return wasm_i32x4_splat(0); }
[[nodiscard]] NNUE_INLINE NnueVec nnue_add32(NnueVec a, NnueVec b) noexcept { return wasm_i32x4_add(a, b); }
[[nodiscard]] NNUE_INLINE NnueVec nnue_dpwssd(NnueVec sum, NnueVec a, NnueVec b) noexcept {
  return wasm_i32x4_add(sum, wasm_i32x4_dot_i16x8(a, b));
}
[[nodiscard]] NNUE_INLINE int32_t nnue_hadd32(NnueVec v) noexcept {
  return wasm_i32x4_extract_lane(v, 0) + wasm_i32x4_extract_lane(v, 1) + wasm_i32x4_extract_lane(v, 2) +
         wasm_i32x4_extract_lane(v, 3);
}
#else
#define PATRICIA_NNUE_SIMD 0
#endif
''')


def rodent(src):
    j = lambda f: os.path.join(src, f)
    # Its files (personalities) live in /rodent/ inside the worker, since there is no executable path to start from.
    edit(j('rodenthome.cpp'), '#elif defined (__APPLE__)\n',
         '#elif defined(__EMSCRIPTEN__)\n    RodentHomeDirWStr = L"/rodent/";\n\n#elif defined (__APPLE__)\n')
    # Nothing to read while it searches: the page ends the worker to stop a search.
    edit(j('util.cpp'), 'bool InputAvailable() {\n', 'bool InputAvailable() {\n#ifdef __EMSCRIPTEN__\n    return false;\n#endif\n')
    # No wordexp in the browser's C library: no environment-variable folders, as Rodent already does for Android.
    edit(j('rodent.h'), '    #ifndef ANDROID\n        bool ChDirEnv(const char *env_name);',
         '    #if !defined(ANDROID) && !defined(__EMSCRIPTEN__)\n        bool ChDirEnv(const char *env_name);')
    edit(j('util.cpp'), '#ifndef ANDROID\nbool ChDirEnv(const char *env_name) {', '#if !defined(ANDROID) && !defined(__EMSCRIPTEN__)\nbool ChDirEnv(const char *env_name) {')
    # main() sets up, then waits for commands instead of reading them.
    edit(j('main.cpp'), '    CheckGUI();\n\n    UciLoop();\n}', '    CheckGUI();\n\n#ifndef __EMSCRIPTEN__\n    UciLoop();\n#endif\n}')
    # The input loop's body as command(), for one line. Its first two lines read and split the input, done here.
    s = open(j('uci.cpp'), encoding='utf-8').read()
    loop = s[s.index('void UciLoop() {'):]
    body = block(loop, 'for (;;) {')
    head = '\n        ReadLine(command, sizeof(command));\n        ptr = ParseToken(command, token);\n'
    if not body.startswith(head):
        sys.exit('uci.cpp: the input loop no longer starts as expected')
    body = body[len(head):]
    s += ('\n#ifdef __EMSCRIPTEN__\n'
          '#include <emscripten/emscripten.h>\n'
          'extern "C" EMSCRIPTEN_KEEPALIVE void command(const char *line) {\n'
          '    static char command[4096];\n'
          '    static POS p[1];\n'
          '    static bool started = false;\n'
          '    char token[80]; const char *ptr;\n'
          '    if (!started) { started = true; p->SetPosition(START_POS); Trans.AllocTrans(16); }\n'
          '    strncpy(command, line, sizeof(command) - 1);\n'
          '    ptr = ParseToken(command, token);\n'
          '    do {' + body + '} while (false);\n'
          '    fflush(stdout);\n'
          '}\n'
          '#endif\n')
    open(j('uci.cpp'), 'w', encoding='utf-8').write(s)


if __name__ == '__main__':
    if len(sys.argv) != 3 or sys.argv[1] not in ('patricia', 'rodent'):
        sys.exit(__doc__ if __doc__ else 'usage: port.py patricia|rodent <source dir>')
    globals()[sys.argv[1]](sys.argv[2])
