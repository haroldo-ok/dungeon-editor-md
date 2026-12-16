"""Python side of tests/gpgx_drive: play the ROM step by step and read its RAM
by symbol (out/release/symbol.txt)."""
import os, subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CORE = os.environ.get("GPGX_CORE", "/home/claude/emu/Genesis-Plus-GX/genesis_plus_gx_libretro.so")
BTN = {"up": 1, "down": 2, "left": 4, "right": 8, "b": 16, "c": 32, "a": 64, "start": 128, "none": 0}


class TestFail(Exception):
    pass


class Emu:
    def __init__(self, rom=None, symbols=None):
        rom = rom or os.environ.get("TEST_ROM") or os.path.join(ROOT, "out", "rom.bin")
        symbols = symbols or os.path.join(ROOT, "out", "release", "symbol.txt")
        self.sym = {}
        for ln in open(symbols):
            p = ln.split()
            if len(p) >= 3:
                name = p[2].split(".")[0]          # LTO suffixes (.lto_priv.0)
                self.sym.setdefault(name, int(p[0], 16))
        self.p = subprocess.Popen([os.path.join(ROOT, "tests", "gpgx_drive"), CORE, rom],
                                  stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, bufsize=1)
        self.frame = 0

    def cmd(self, s):
        self.p.stdin.write(s + "\n")
        self.p.stdin.flush()
        return self.p.stdout.readline().strip()

    def run(self, n, btn="none"):
        mask = btn if isinstance(btn, int) else sum(BTN[b] for b in btn.split("+"))
        r = self.cmd(f"run {n} {mask}")
        self.frame = int(r.split()[1])

    def addr(self, name):
        if isinstance(name, int):
            return name
        base, _, off = name.partition("+")
        if base not in self.sym:
            raise TestFail(f"symbol {base} not in the map")
        return self.sym[base] + (int(off, 0) if off else 0)

    def peek(self, name, size=1):
        h = self.cmd(f"peek {self.addr(name):x} {size}")
        return int(h, 16)

    def poke(self, name, val, size=1):
        a = self.addr(name)
        for i in range(size):
            self.cmd(f"poke {a + i:x} {(val >> (8 * (size - 1 - i))) & 255:x}")

    def shot(self, path):
        self.cmd(f"shot {path}")

    def audio(self):
        return float(self.cmd("audio"))

    def sram(self, n):
        return bytes.fromhex(self.cmd(f"sram {n}"))

    def reset(self):
        self.cmd("reset")

    def press(self, btn, after=0, hold=4):
        self.run(hold, btn)
        self.run(1)
        if after:
            self.run(after)

    def wait_until(self, fn, limit, what="condition", step=2):
        start = self.frame
        while not fn():
            if self.frame - start > limit:
                raise TestFail(f"timeout after {limit} frames waiting for {what}")
            self.run(step)

    def expect(self, cond, what):
        if not cond:
            raise TestFail(what)

    def close(self):
        try:
            self.cmd("quit")
        except Exception:
            pass
        self.p.wait()
