# Genesis Dungeon engine - build:  make   (-> out/rom.bin, the engine without content)
#   needs GDK (SGDK 2.x), an m68k GCC, Java, Python 3
#   The game itself is a content blob written by the editor (editor/src/compiler.js)
#   and appended to this ROM; see tools/mkengine.py.
GDK ?= /opt/sgdk
export GDK
EXTRA :=

all: data
	$(MAKE) -f sgdk.mk release EXTRA_FLAGS="$(EXTRA)"
	@ls -l out/rom.bin

data: res/banks.bin src/kernels.s

src/kernels.s: tools/mkkernels.py tools/proj.py
	python3 tools/mkkernels.py

res/banks.bin inc/gen.h gen/layout.json: tools/mkengine.py tools/proj.py
	python3 tools/mkengine.py

clean:
	$(MAKE) -f sgdk.mk clean
	rm -f res/banks.bin inc/gen.h gen/layout.json

.PHONY: all data clean
