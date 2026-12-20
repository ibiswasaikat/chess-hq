// Patricia in a browser worker: the page sends one UCI command at a time to command(), and a search runs on this
// thread until it finishes (port.py turns Patricia's input loop into uci_command and its search thread into a call).
#include "search.h"
#include "uci.h"
#include <emscripten/emscripten.h>
#include <memory>

static Position position;
static std::unique_ptr<ThreadInfo> info;

extern "C" EMSCRIPTEN_KEEPALIVE void command(const char *line) {
  if (!info) {
    info = std::make_unique<ThreadInfo>();
    init_LMR();
    init_bbs();
    new_game(*info, TT);
    set_board(position, *info, "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
  }
  uci_command(*info, position, line);
  fflush(stdout);
}

int main() { return 0; }
