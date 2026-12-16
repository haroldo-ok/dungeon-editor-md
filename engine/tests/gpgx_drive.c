/* gpgx_drive.c - an interactive headless Genesis for scripted tests.
 *
 * Loads the Genesis Plus GX libretro core and a ROM, then reads commands on
 * stdin and answers on stdout, one line each, so a Python test (tests/emu.py)
 * can play the game step by step and look at its RAM in between (the libretro
 * harness from the SGDK skill only runs fixed-frame scripts).
 *
 *   run N MASK      run N frames holding the buttons in MASK
 *                   (1 up 2 down 4 left 8 right 16 B 32 C 64 A 128 Start)
 *   peek ADDR LEN   LEN bytes of 68000 work RAM at ADDR (hex, any 0xFFxxxx
 *                   alias); answered as hex in 68000 byte order
 *   poke ADDR VAL   write one byte
 *   shot PATH       the last frame as a PPM
 *   audio           mean |sample| since the previous 'audio'
 *   sram N          the first N bytes of cartridge SRAM (hex)
 *   wav PATH        start recording audio (16-bit stereo 44.1 kHz WAV)
 *   wavstop         finish the recording
 *   reset           console reset (RAM and SRAM survive)
 *   quit
 *
 * Build: cc -O2 -o gpgx_drive tests/gpgx_drive.c -I<libretro.h dir> -ldl
 */
#include <dlfcn.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdarg.h>
#include "libretro.h"

static enum retro_pixel_format pixFmt = RETRO_PIXEL_FORMAT_0RGB1555;
static uint8_t rgb[1024 * 512 * 3];
static unsigned W, H;
static unsigned pad;
static double energy; static unsigned long long nsamp;
static FILE *wav; static uint32_t wavn;

static void cb_log(enum retro_log_level l, const char *f, ...) { (void)l; (void)f; }
static bool cb_env(unsigned cmd, void *data)
{
    switch (cmd) {
    case RETRO_ENVIRONMENT_SET_PIXEL_FORMAT: pixFmt = *(const enum retro_pixel_format *)data; return true;
    case RETRO_ENVIRONMENT_GET_CAN_DUPE: *(bool *)data = true; return true;
    case RETRO_ENVIRONMENT_GET_LOG_INTERFACE: ((struct retro_log_callback *)data)->log = cb_log; return true;
    case RETRO_ENVIRONMENT_GET_SYSTEM_DIRECTORY:
    case RETRO_ENVIRONMENT_GET_SAVE_DIRECTORY: *(const char **)data = "."; return true;
    default: return false;
    }
}
static void cb_video(const void *data, unsigned w, unsigned h, size_t pitch)
{
    if (!data || w > 1024 || h > 512) return;
    W = w; H = h;
    for (unsigned y = 0; y < h; y++)
        for (unsigned x = 0; x < w; x++) {
            uint8_t *o = &rgb[(y * w + x) * 3];
            if (pixFmt == RETRO_PIXEL_FORMAT_XRGB8888) {
                uint32_t p = ((const uint32_t *)((const uint8_t *)data + y * pitch))[x];
                o[0] = p >> 16; o[1] = p >> 8; o[2] = p;
            } else if (pixFmt == RETRO_PIXEL_FORMAT_RGB565) {
                uint16_t p = ((const uint16_t *)((const uint8_t *)data + y * pitch))[x];
                o[0] = ((p >> 11) & 31) << 3; o[1] = ((p >> 5) & 63) << 2; o[2] = (p & 31) << 3;
            } else {
                uint16_t p = ((const uint16_t *)((const uint8_t *)data + y * pitch))[x];
                o[0] = ((p >> 10) & 31) << 3; o[1] = ((p >> 5) & 31) << 3; o[2] = (p & 31) << 3;
            }
        }
}
static void cb_poll(void) {}
static int16_t cb_input(unsigned port, unsigned dev, unsigned idx, unsigned id)
{
    (void)idx;
    if (port || dev != RETRO_DEVICE_JOYPAD) return 0;
    switch (id) {
    case RETRO_DEVICE_ID_JOYPAD_UP: return !!(pad & 1);
    case RETRO_DEVICE_ID_JOYPAD_DOWN: return !!(pad & 2);
    case RETRO_DEVICE_ID_JOYPAD_LEFT: return !!(pad & 4);
    case RETRO_DEVICE_ID_JOYPAD_RIGHT: return !!(pad & 8);
    case RETRO_DEVICE_ID_JOYPAD_B: return !!(pad & 16);       /* Genesis B */
    case RETRO_DEVICE_ID_JOYPAD_A: return !!(pad & 32);       /* Genesis C */
    case RETRO_DEVICE_ID_JOYPAD_Y: return !!(pad & 64);       /* Genesis A */
    case RETRO_DEVICE_ID_JOYPAD_START: return !!(pad & 128);
    }
    return 0;
}
static void acc(const int16_t *d, size_t n)
{
    for (size_t i = 0; i < n * 2; i++) energy += d[i] < 0 ? -d[i] : d[i];
    nsamp += n * 2;
    if (wav) { fwrite(d, 4, n, wav); wavn += (uint32_t)n; }
}
static void wav_hdr(FILE *f, uint32_t n)
{
    uint32_t rate = 44100, v;
    fwrite("RIFF", 1, 4, f); v = 36 + n * 4; fwrite(&v, 4, 1, f); fwrite("WAVEfmt ", 1, 8, f);
    v = 16; fwrite(&v, 4, 1, f);
    uint16_t pcm = 1, ch = 2, ba = 4, bits = 16;
    fwrite(&pcm, 2, 1, f); fwrite(&ch, 2, 1, f); fwrite(&rate, 4, 1, f);
    v = rate * 4; fwrite(&v, 4, 1, f); fwrite(&ba, 2, 1, f); fwrite(&bits, 2, 1, f);
    fwrite("data", 1, 4, f); v = n * 4; fwrite(&v, 4, 1, f);
}
static size_t cb_abatch(const int16_t *d, size_t n) { acc(d, n); return n; }
static void cb_a(int16_t l, int16_t r) { int16_t s[2] = { l, r }; acc(s, 1); }

#define SYM(T, v, s) T v = (T)dlsym(h, s); if (!v) { fprintf(stderr, "no %s\n", s); return 2; }
typedef void (*f_env)(retro_environment_t); typedef void (*f_vid)(retro_video_refresh_t);
typedef void (*f_as)(retro_audio_sample_t); typedef void (*f_ab)(retro_audio_sample_batch_t);
typedef void (*f_ip)(retro_input_poll_t); typedef void (*f_is)(retro_input_state_t);
typedef void (*f_v)(void); typedef bool (*f_ld)(const struct retro_game_info *);
typedef void (*f_ctl)(unsigned, unsigned); typedef void *(*f_md)(unsigned); typedef size_t (*f_ms)(unsigned);

int main(int argc, char **argv)
{
    if (argc != 3) { fprintf(stderr, "usage: gpgx_drive CORE.so ROM.bin\n"); return 1; }
    void *h = dlopen(argv[1], RTLD_NOW);
    if (!h) { fprintf(stderr, "%s\n", dlerror()); return 2; }
    SYM(f_env, s_env, "retro_set_environment"); SYM(f_vid, s_vid, "retro_set_video_refresh");
    SYM(f_as, s_as, "retro_set_audio_sample"); SYM(f_ab, s_ab, "retro_set_audio_sample_batch");
    SYM(f_ip, s_ip, "retro_set_input_poll"); SYM(f_is, s_is, "retro_set_input_state");
    SYM(f_v, r_init, "retro_init"); SYM(f_ld, r_load, "retro_load_game"); SYM(f_v, r_run, "retro_run");
    SYM(f_v, r_reset, "retro_reset"); SYM(f_ctl, s_ctl, "retro_set_controller_port_device");
    SYM(f_md, m_data, "retro_get_memory_data"); SYM(f_ms, m_size, "retro_get_memory_size");
    s_env(cb_env); s_vid(cb_video); s_as(cb_a); s_ab(cb_abatch); s_ip(cb_poll); s_is(cb_input);
    r_init();
    FILE *f = fopen(argv[2], "rb");
    if (!f) return 2;
    fseek(f, 0, SEEK_END); long sz = ftell(f); fseek(f, 0, SEEK_SET);
    void *rom = malloc(sz);
    if (fread(rom, 1, sz, f) != (size_t)sz) return 2;
    fclose(f);
    struct retro_game_info gi = { argv[2], rom, (size_t)sz, NULL };
    if (!r_load(&gi)) return 2;
    s_ctl(0, RETRO_DEVICE_JOYPAD);
    uint8_t *ram = m_data(RETRO_MEMORY_SYSTEM_RAM);
    char line[1024];
    unsigned long frame = 0;
    setvbuf(stdout, NULL, _IOLBF, 0);
    while (fgets(line, sizeof line, stdin)) {
        char cmd[16], arg[512]; unsigned long a = 0, b = 0;
        arg[0] = 0;
        if (sscanf(line, "%15s", cmd) != 1) continue;
        if (!strcmp(cmd, "run")) {
            sscanf(line, "%*s %lu %lu", &a, &b);
            pad = (unsigned)b;
            while (a--) { r_run(); frame++; }
            printf("ok %lu\n", frame);
        } else if (!strcmp(cmd, "peek")) {
            sscanf(line, "%*s %lx %lu", &a, &b);
            for (unsigned long i = 0; i < b; i++) printf("%02x", ram[((a + i) & 0xFFFF) ^ 1]);
            printf("\n");
        } else if (!strcmp(cmd, "poke")) {
            sscanf(line, "%*s %lx %lx", &a, &b);
            ram[(a & 0xFFFF) ^ 1] = (uint8_t)b;
            printf("ok\n");
        } else if (!strcmp(cmd, "shot")) {
            sscanf(line, "%*s %511s", arg);
            FILE *o = fopen(arg, "wb");
            if (o) { fprintf(o, "P6\n%u %u\n255\n", W, H); fwrite(rgb, 3, (size_t)W * H, o); fclose(o); }
            printf("ok\n");
        } else if (!strcmp(cmd, "audio")) {
            printf("%.1f\n", nsamp ? energy / nsamp : 0.0);
            energy = 0; nsamp = 0;
        } else if (!strcmp(cmd, "sram")) {
            sscanf(line, "%*s %lu", &a);
            uint8_t *s = m_data(RETRO_MEMORY_SAVE_RAM); size_t n = m_size(RETRO_MEMORY_SAVE_RAM);
            for (unsigned long i = 0; i < a && i < n; i++) printf("%02x", s[i]);
            printf("\n");
        } else if (!strcmp(cmd, "wav")) {
            sscanf(line, "%*s %511s", arg);
            wav = fopen(arg, "wb"); wavn = 0;
            if (wav) wav_hdr(wav, 0);
            printf("ok\n");
        } else if (!strcmp(cmd, "wavstop")) {
            if (wav) { fseek(wav, 0, SEEK_SET); wav_hdr(wav, wavn); fclose(wav); wav = NULL; }
            printf("ok\n");
        } else if (!strcmp(cmd, "reset")) {
            r_reset();
            printf("ok\n");
        } else if (!strcmp(cmd, "quit")) {
            break;
        } else {
            printf("? %s\n", cmd);
        }
    }
    return 0;
}
