#!/bin/bash
# The engine's headless tests on a ROM built from the editor's sample project
# (the original game).  Needs the Genesis Plus GX libretro core:
#   GPGX_CORE=/path/to/genesis_plus_gx_libretro.so tests/run_tests.sh
set -e
cd "$(dirname "$0")/.."
[ -x tests/gpgx_drive ] || cc -O2 -o tests/gpgx_drive tests/gpgx_drive.c -I "${LIBRETRO_INC:-$(dirname "$GPGX_CORE")/libretro/libretro-common/include}" -ldl
META=gen/meta.json node ../editor/tools/mkrom.js ../editor/default.json . out/sample.bin
export TEST_ROM=out/sample.bin
python3 tests/audio.py
python3 tests/play.py
python3 tests/shop_save.py
echo "ALL TESTS PASSED"
