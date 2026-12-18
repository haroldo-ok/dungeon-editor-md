/* setjmp is only used by the 68000 cores to raise an address error (a ROM
   bug that crashes real hardware too): there it stops the emulator. */
#ifndef FAKE_SETJMP_H
#define FAKE_SETJMP_H
typedef int jmp_buf[1];
void gx_address_error(void) __attribute__((noreturn));
#define setjmp(b) 0
#define longjmp(b, v) gx_address_error()
#endif
