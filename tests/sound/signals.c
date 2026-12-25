/*
 * Pretends to be a game: a window on the whole screen that turns white for a moment every
 * now and then, with a tone at the same time. In between, there is a quiet hum.
 *
 * For each signal, it prints when Windows showed it and when Windows played it, in seconds.
 * So a test can compare the recording with what really happened.
 *
 *   signals.exe <seconds>
 *
 * With a frequency, it is another app instead, which only plays a quiet tone.
 *
 *   signals.exe <seconds> <frequency>
 */
#define COBJMACROS
#include <initguid.h>
#include <windows.h>
#include <audioclient.h>
#include <dwmapi.h>
#include <math.h>
#include <mmdeviceapi.h>
#include <stdio.h>

/* This doesn't go along with any frame rate, so signals come at every point within a frame. */
#define EVERY 1.21
#define LENGTH 0.1
/* In units of 100 ns. The sound card gets its sound this long before playing it. */
#define BUFFER 1000000

static double ticks_per_second;

static double now(void) {
  LARGE_INTEGER ticks;
  QueryPerformanceCounter(&ticks);
  return ticks.QuadPart / ticks_per_second;
}

static void check(HRESULT status, const char *what) {
  if (SUCCEEDED(status)) return;
  fprintf(stderr, "%s failed: %08lx\n", what, status);
  exit(1);
}

static IAudioClient *client;
static IAudioRenderClient *renderer;
static IAudioClock *speaker;
static WAVEFORMATEX *format;
static UINT32 buffer_size;
/* How many frames of sound have been handed over. */
static UINT64 written;

static void open_sound(void) {
  IMMDeviceEnumerator *devices;
  IMMDevice *device;
  check(CoInitializeEx(NULL, COINIT_MULTITHREADED), "CoInitializeEx");
  check(CoCreateInstance(&CLSID_MMDeviceEnumerator, NULL, CLSCTX_ALL, &IID_IMMDeviceEnumerator,
                         (void **)&devices), "CoCreateInstance");
  check(IMMDeviceEnumerator_GetDefaultAudioEndpoint(devices, eRender, eConsole, &device), "Finding a sound card");
  check(IMMDevice_Activate(device, &IID_IAudioClient, CLSCTX_ALL, NULL, (void **)&client), "Activate");
  check(IAudioClient_GetMixFormat(client, &format), "GetMixFormat");
  if (format->wBitsPerSample != 32) check(E_NOTIMPL, "Sound with other than 32 bits");
  check(IAudioClient_Initialize(client, AUDCLNT_SHAREMODE_SHARED, 0, BUFFER, 0, format, NULL), "Initialize");
  check(IAudioClient_GetBufferSize(client, &buffer_size), "GetBufferSize");
  check(IAudioClient_GetService(client, &IID_IAudioRenderClient, (void **)&renderer), "IAudioRenderClient");
  check(IAudioClient_GetService(client, &IID_IAudioClock, (void **)&speaker), "IAudioClock");
}

/* Whether there is a signal at some time after the start. */
static BOOL is_signal(double time) {
  return time >= EVERY && fmod(time, EVERY) < LENGTH;
}

/* The frequency of the tone that another app plays, or 0 for a game. */
static double tone;

static void fill_sound(void) {
  UINT32 waiting;
  float *data;
  check(IAudioClient_GetCurrentPadding(client, &waiting), "GetCurrentPadding");
  UINT32 count = buffer_size - waiting;
  if (count == 0) return;
  check(IAudioRenderClient_GetBuffer(renderer, count, (BYTE **)&data), "GetBuffer");
  for (UINT32 i = 0; i < count; i++, written++) {
    float level = is_signal((double)written / format->nSamplesPerSec) ? 0.2f : 0.01f;
    float value = written % 100 < 50 ? level : -level;
    if (tone) value = (float)(0.01 * sin(6.283185307179586 * fmod(tone * written / format->nSamplesPerSec, 1)));
    for (int channel = 0; channel < format->nChannels; channel++) *data++ = value;
  }
  check(IAudioRenderClient_ReleaseBuffer(renderer, count, 0), "ReleaseBuffer");
}

/* When the speakers played the first sound, going by what they are playing now. */
static double find_start(void) {
  UINT64 rate, position, at;
  check(IAudioClock_GetFrequency(speaker, &rate), "GetFrequency");
  check(IAudioClock_GetPosition(speaker, &position, &at), "GetPosition");
  return at / 1e7 - (double)position / rate;
}

int main(int count, char **arguments) {
  double seconds = count > 1 ? atof(arguments[1]) : 30;
  LARGE_INTEGER frequency;
  QueryPerformanceFrequency(&frequency);
  ticks_per_second = (double)frequency.QuadPart;
  setvbuf(stdout, NULL, _IONBF, 0);
  SetProcessDPIAware();

  if (count > 2) {
    tone = atof(arguments[2]);
    open_sound();
    fill_sound();
    check(IAudioClient_Start(client), "Start");
    for (double start = now(); now() - start < seconds; Sleep(10)) fill_sound();
    return 0;
  }

  int width = GetSystemMetrics(SM_CXSCREEN), height = GetSystemMetrics(SM_CYSCREEN);
  HWND window = CreateWindowExA(WS_EX_TOPMOST, "STATIC", "Signals", WS_POPUP | WS_VISIBLE, 0, 0,
                                width, height, NULL, NULL, NULL, NULL);
  HDC canvas = GetDC(window);
  HBRUSH black = GetStockObject(BLACK_BRUSH), white = GetStockObject(WHITE_BRUSH);

  open_sound();
  fill_sound();
  check(IAudioClient_Start(client), "Start");
  Sleep(500);

  BOOL was_white = FALSE;
  double interval = 1 / 60.0, last = now();
  for (int frame = 0; now() - find_start() < seconds; frame++) {
    MSG message;
    while (PeekMessageA(&message, NULL, 0, 0, PM_REMOVE)) DispatchMessageA(&message);
    fill_sound();

    /* This picture is shown at about the end of the loop. */
    double start = find_start();
    BOOL is_white = is_signal(now() + interval - start);
    RECT all = {0, 0, width, height}, dot = {frame * 8 % width, 0, frame * 8 % width + 40, 40};
    FillRect(canvas, &all, is_white ? white : black);
    FillRect(canvas, &dot, GetStockObject(GRAY_BRUSH));
    GdiFlush();
    /* Returns as soon as the picture is there. */
    DwmFlush();

    double shown = now();
    interval = 0.9 * interval + 0.1 * (shown - last);
    last = shown;
    if (is_white && !was_white) printf("%.6f %.6f\n", shown, start + EVERY * round((shown - start) / EVERY));
    was_white = is_white;
  }
  return 0;
}
