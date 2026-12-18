#!/bin/bash
# Build Genesis Plus GX + front.c to ../vendor/gpgx.wasm with plain clang (18+),
# wasm-ld and the WASI sysroot (no Emscripten):
#   git clone https://github.com/libretro/Genesis-Plus-GX   (built at 51348f6)
#   curl -LO https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-24/wasi-sysroot-24.0.tar.gz
#   curl -LO https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-24/libclang_rt.builtins-wasm32-wasi-24.0.tar.gz
#   GPGX=path/to/Genesis-Plus-GX WASI=dir/with/both/unpacked ./build.sh
set -e
W=$(cd "$(dirname "$0")" && pwd)
G=${GPGX:-/home/claude/emu/Genesis-Plus-GX}; WASI=${WASI:-/home/claude/wasi}; SYS=$WASI/wasi-sysroot-24.0
mkdir -p $W/obj
L=$G/libretro; LC=$L/libretro-common
SRC=$(ls $G/core/*.c $G/core/z80/*.c $G/core/m68k/*.c $G/core/ntsc/*.c $G/core/sound/*.c $G/core/input_hw/*.c $G/core/cd_hw/*.c $G/core/cart_hw/*.c $G/core/cart_hw/svp/*.c)
for f in streams/file_stream.c streams/file_stream_transforms.c compat/fopen_utf8.c compat/compat_snprintf.c compat/compat_strl.c compat/compat_strcasestr.c compat/compat_posix_string.c encodings/encoding_utf.c file/file_path.c file/retro_dirent.c lists/string_list.c lists/dir_list.c memmap/memalign.c string/stdstring.c vfs/vfs_implementation.c; do SRC="$SRC $LC/$f"; done
for f in adler32 crc32 inffast inflate inftrees zutil; do SRC="$SRC $L/deps/zlib-1.2.11/$f.c"; done
SRC="$SRC $L/libretro.c $W/front.c"
INC="-I$W/fake -I$L -I$LC/include -I$L/deps/zlib-1.2.11"
for d in core core/z80 core/m68k core/ntsc core/sound core/sound/minimp3 core/input_hw core/cd_hw core/cart_hw core/cart_hw/svp; do INC="$INC -I$G/$d"; done
CF="--target=wasm32-wasi --sysroot=$SYS -O3 -DNDEBUG -DLSB_FIRST -DALIGN_LONG -DBYTE_ORDER=LITTLE_ENDIAN -DHAVE_ZLIB -DUSE_16BPP_RENDERING -DFRONTEND_SUPPORTS_RGB565 -D__LIBRETRO__ -DUSE_LIBRETRO_VFS -DM68K_OVERCLOCK_SHIFT=20 -DZ80_OVERCLOCK_SHIFT=20 -DHAVE_YM3438_CORE -DHAVE_OPLL_CORE -DMAXROMSIZE=10485760 -include $W/prefix.h -D_WASI_EMULATED_SIGNAL -D_WASI_EMULATED_MMAN -D_WASI_EMULATED_PROCESS_CLOCKS -w -fno-strict-aliasing"
OBJS=""
compile() { o=$W/obj/$(echo $1 | md5sum | cut -c1-12).o; if [ ! -f $o -o $1 -nt $o ]; then clang $CF $INC -c $1 -o $o || { echo "FAIL $1"; return 1; }; fi; }
export -f compile; export CF INC W
echo $SRC | tr ' ' '\n' | xargs -P 2 -I{} bash -c 'compile {}'
for s in $SRC; do OBJS="$OBJS $W/obj/$(echo $s | md5sum | cut -c1-12).o"; done
wasm-ld --no-entry --export-dynamic -L$SYS/lib/wasm32-wasi -lc -lwasi-emulated-signal -lwasi-emulated-mman -lwasi-emulated-process-clocks \
  $WASI/libclang_rt.builtins-wasm32-wasi-24.0/libclang_rt.builtins-wasm32.a $SYS/lib/wasm32-wasi/crt1-reactor.o \
  --export=_initialize -z stack-size=1048576 --initial-memory=67108864 --max-memory=268435456 \
  $OBJS --strip-all -o $W/../vendor/gpgx.wasm
ls -la $W/../vendor/gpgx.wasm
