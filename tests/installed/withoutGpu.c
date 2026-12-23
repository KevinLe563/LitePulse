/*
 * Lets FFmpeg capture windows and screens on a computer without a graphics card, like the
 * ones that run the tests on GitHub. This is not part of the app.
 *
 * FFmpeg insists on a Direct3D device that can also decode videos. Capturing never uses
 * that part, but the software renderer of Windows doesn't have it, so FFmpeg gives up.
 * This hands FFmpeg placeholders for the two missing objects.
 *
 * To get loaded, it takes the place of a library that FFmpeg links to for old webcams:
 * compile it to "avicap32.dll", next to ffmpeg.exe.
 */
#define COBJMACROS
#include <initguid.h>
#include <d3d11.h>
#include <string.h>

typedef HRESULT(STDMETHODCALLTYPE *QueryInterface)(void *object, REFIID id, void **result);

/* An object that can be released. It turns down everything else. */
static ULONG STDMETHODCALLTYPE count_nothing(void *object) { return 1; }
static HRESULT STDMETHODCALLTYPE turn_down(void *object) { return E_NOTIMPL; }
static void *placeholder_functions[100] = {turn_down, count_nothing, count_nothing};
static void *placeholder = placeholder_functions;

static PFN_D3D11_CREATE_DEVICE create_device;
static QueryInterface query_device, query_context;

static HRESULT query(QueryInterface original, REFIID missing, void *object, REFIID id, void **result) {
  HRESULT status = original(object, id, result);
  if (SUCCEEDED(status) || !IsEqualGUID(id, missing)) return status;
  *result = &placeholder;
  return S_OK;
}

static HRESULT STDMETHODCALLTYPE query_device_or_pretend(void *object, REFIID id, void **result) {
  return query(query_device, &IID_ID3D11VideoDevice, object, id, result);
}

static HRESULT STDMETHODCALLTYPE query_context_or_pretend(void *object, REFIID id, void **result) {
  return query(query_context, &IID_ID3D11VideoContext, object, id, result);
}

/* Changes a pointer in memory that is meant to be read only. */
static void replace(void **place, void *replacement) {
  DWORD protection;
  VirtualProtect(place, sizeof *place, PAGE_READWRITE, &protection);
  *place = replacement;
  VirtualProtect(place, sizeof *place, protection, &protection);
}

static HRESULT WINAPI create_and_extend(IDXGIAdapter *adapter, D3D_DRIVER_TYPE type, HMODULE software,
                                        UINT flags, const D3D_FEATURE_LEVEL *levels, UINT level_count,
                                        UINT version, ID3D11Device **device, D3D_FEATURE_LEVEL *level,
                                        ID3D11DeviceContext **context) {
  HRESULT status = create_device(adapter, type, software, flags, levels, level_count, version, device,
                                 level, context);
  if (FAILED(status) || !device || query_device) return status;

  /* Every Windows object begins with a table of its functions, and QueryInterface comes first. */
  ID3D11DeviceContext *immediate;
  ID3D11Device_GetImmediateContext(*device, &immediate);
  void **device_functions = *(void ***)*device;
  void **context_functions = *(void ***)immediate;
  query_device = (QueryInterface)device_functions[0];
  query_context = (QueryInterface)context_functions[0];
  replace(device_functions, query_device_or_pretend);
  replace(context_functions, query_context_or_pretend);
  ID3D11DeviceContext_Release(immediate);
  return status;
}

/* What ffmpeg.exe calls instead of GetProcAddress. */
static FARPROC WINAPI find_function(HMODULE library, const char *name) {
  FARPROC function = GetProcAddress(library, name);
  if (!function || IS_INTRESOURCE(name) || strcmp(name, "D3D11CreateDevice") != 0) return function;
  create_device = (PFN_D3D11_CREATE_DEVICE)function;
  return (FARPROC)create_and_extend;
}

BOOL WINAPI DllMain(HINSTANCE self, DWORD reason, void *reserved) {
  if (reason != DLL_PROCESS_ATTACH) return TRUE;
  for (int i = 3; i < 100; i++) placeholder_functions[i] = turn_down;

  BYTE *program = (BYTE *)GetModuleHandleW(NULL);
  IMAGE_NT_HEADERS *headers = (IMAGE_NT_HEADERS *)(program + ((IMAGE_DOS_HEADER *)program)->e_lfanew);
  DWORD imports = headers->OptionalHeader.DataDirectory[IMAGE_DIRECTORY_ENTRY_IMPORT].VirtualAddress;
  IMAGE_IMPORT_DESCRIPTOR *library = (IMAGE_IMPORT_DESCRIPTOR *)(program + imports);
  for (; library->Name; library++) {
    void **function = (void **)(program + library->FirstThunk);
    for (; *function; function++) {
      if (*function == (void *)GetProcAddress) replace(function, find_function);
    }
  }
  return TRUE;
}

__declspec(dllexport) HWND WINAPI capCreateCaptureWindowA(LPCSTR name, DWORD style, int x, int y,
                                                         int width, int height, HWND parent, int id) {
  return NULL;
}

__declspec(dllexport) BOOL WINAPI capGetDriverDescriptionA(UINT index, LPSTR name, int name_size,
                                                          LPSTR version, int version_size) {
  return FALSE;
}
