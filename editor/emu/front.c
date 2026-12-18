/* front.c: a tiny libretro frontend for Genesis Plus GX built to WebAssembly.
   JavaScript loads a ROM into memory, runs one frame at a time with the pad
   state, and reads the picture (RGB565) and the sound (stereo int16) back. */
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <stdio.h>
#include "libretro.h"

#define EXPORT(name) __attribute__((export_name(#name)))

static uint8_t *rom;
static size_t rom_size;
static uint16_t video[320 * 240 * 2];          /* frame copied out, packed */
static unsigned vid_w, vid_h;
static int16_t audio[4096 * 2];
static unsigned audio_n;
static uint32_t pads[2];
static struct retro_game_info_ext ext;
static int loaded;

static bool environ_cb(unsigned cmd, void *data) {
  switch (cmd) {
  case RETRO_ENVIRONMENT_GET_GAME_INFO_EXT:
    if (!rom) return false;
    memset(&ext, 0, sizeof ext);
    ext.full_path = "/rom.bin"; ext.dir = "/"; ext.name = "rom"; ext.ext = "bin";
    ext.data = rom; ext.size = rom_size; ext.persistent_data = true;
    *(const struct retro_game_info_ext **)data = &ext;
    return true;
  case RETRO_ENVIRONMENT_SET_PIXEL_FORMAT:
    return *(enum retro_pixel_format *)data == RETRO_PIXEL_FORMAT_RGB565;
  case RETRO_ENVIRONMENT_GET_SYSTEM_DIRECTORY:
  case RETRO_ENVIRONMENT_GET_SAVE_DIRECTORY:
    *(const char **)data = "/";
    return true;
  case RETRO_ENVIRONMENT_GET_CAN_DUPE:
    *(bool *)data = true; return true;
  default:
    return false;
  }
}

static void video_cb(const void *data, unsigned w, unsigned h, size_t pitch) {
  if (!data) return;                            /* duped frame: keep the last one */
  if (w > 320) w = 320; if (h > 240) h = 240;
  vid_w = w; vid_h = h;
  for (unsigned y = 0; y < h; y++)
    memcpy(video + y * w, (const uint8_t *)data + y * pitch, w * 2);
}
static void audio_cb(int16_t l, int16_t r) {
  if (audio_n < 4096) { audio[audio_n * 2] = l; audio[audio_n * 2 + 1] = r; audio_n++; }
}
static size_t audio_batch_cb(const int16_t *d, size_t frames) {
  size_t n = frames;
  if (audio_n + n > 4096) n = 4096 - audio_n;
  memcpy(audio + audio_n * 2, d, n * 4); audio_n += n;
  return frames;
}
static void poll_cb(void) {}
static int16_t input_cb(unsigned port, unsigned device, unsigned index, unsigned id) {
  if (port > 1 || device != RETRO_DEVICE_JOYPAD) return 0;
  if (id == RETRO_DEVICE_ID_JOYPAD_MASK) return (int16_t)pads[port];
  return (pads[port] >> id) & 1;
}

EXPORT(gx_rom_alloc) uint8_t *gx_rom_alloc(uint32_t size) {
  free(rom); rom = malloc(size); rom_size = size; return rom;
}
EXPORT(gx_start) int gx_start(void) {
  static int inited;
  if (loaded) { retro_unload_game(); loaded = 0; }
  if (!inited) {
    retro_set_environment(environ_cb);
    retro_set_video_refresh(video_cb);
    retro_set_audio_sample(audio_cb);
    retro_set_audio_sample_batch(audio_batch_cb);
    retro_set_input_poll(poll_cb);
    retro_set_input_state(input_cb);
    retro_init();
    inited = 1;
  }
  struct retro_game_info info = { "/rom.bin", rom, rom_size, NULL };
  loaded = retro_load_game(&info);
  if (loaded) {
    retro_set_controller_port_device(0, RETRO_DEVICE_JOYPAD);
    retro_set_controller_port_device(1, RETRO_DEVICE_JOYPAD);
  }
  return loaded;
}
EXPORT(gx_reset) void gx_reset(void) { if (loaded) retro_reset(); }
EXPORT(gx_frame) void gx_frame(uint32_t p1, uint32_t p2) {
  pads[0] = p1; pads[1] = p2; audio_n = 0;
  if (loaded) retro_run();
}
EXPORT(gx_video) uint16_t *gx_video(void) { return video; }
EXPORT(gx_width) unsigned gx_width(void) { return vid_w; }
EXPORT(gx_height) unsigned gx_height(void) { return vid_h; }
EXPORT(gx_audio) int16_t *gx_audio(void) { return audio; }
EXPORT(gx_audio_frames) unsigned gx_audio_frames(void) { return audio_n; }
EXPORT(gx_sample_rate) double gx_sample_rate(void) {
  struct retro_system_av_info av; retro_get_system_av_info(&av); return av.timing.sample_rate;
}
EXPORT(gx_fps) double gx_fps(void) {
  struct retro_system_av_info av; retro_get_system_av_info(&av); return av.timing.fps;
}
/* battery save RAM, so saves survive between runs */
EXPORT(gx_sram) void *gx_sram(void) { return retro_get_memory_data(RETRO_MEMORY_SAVE_RAM); }
EXPORT(gx_sram_size) size_t gx_sram_size(void) { return retro_get_memory_size(RETRO_MEMORY_SAVE_RAM); }
/* save states */
EXPORT(gx_state_size) size_t gx_state_size(void) { return retro_serialize_size(); }
EXPORT(gx_state_save) int gx_state_save(void *buf, size_t n) { return retro_serialize(buf, n); }
EXPORT(gx_state_load) int gx_state_load(const void *buf, size_t n) { return retro_unserialize(buf, n); }
EXPORT(gx_malloc) void *gx_malloc(size_t n) { return malloc(n); }
EXPORT(gx_free) void gx_free(void *p) { free(p); }
/* a 68000 address error (see fake/setjmp.h): JS sees the trap */
__attribute__((import_module("env"), import_name("address_error"))) void js_address_error(void);
void gx_address_error(void) { js_address_error(); __builtin_trap(); }
