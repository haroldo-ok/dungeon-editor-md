#!/usr/bin/env python3
"""capture N seconds of title-screen audio to a wav: title_audio.py out.wav seconds"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from emu import Emu
E = Emu()
E.wait_until(lambda: E.peek("in_title") == 1, 900, "title")
E.cmd(f"wav {sys.argv[1]}"); E.run(int(60 * float(sys.argv[2]))); E.cmd("wavstop")
E.close()
