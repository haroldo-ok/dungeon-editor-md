#include <genesis.h>

__attribute__((externally_visible))
const ROMHeader rom_header = {
    "SEGA MEGA DRIVE ",
    "(C)CLAUDE 2026  ",
    "GENESIS DUNGEON                                 ",
    "GENESIS DUNGEON                                 ",
    "GM 00000000-00",
    0x000,
    "J6              ",
    0x00000000,
    0x0019FFFF,
    0xE0FF0000,
    0xE0FFFFFF,
    "RA",
    0xF820,
    0x00200000,
    0x0020FFFF,
    "\0\0\0\0\0\0\0\0\0\0\0",   /* 0x1BC: the content blob's address (the editor writes it) */
    "MADE WITH THE GENESIS DUNGEON EDITOR    ",
    "JUE             "
};
