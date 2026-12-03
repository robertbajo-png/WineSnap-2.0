#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <werapi.h>
#include <node_api.h>

namespace {
napi_value Initialize(napi_env env, napi_value exports) {
  constexpr DWORD queue = WER_FAULT_REPORTING_FLAG_QUEUE | WER_FAULT_REPORTING_FLAG_QUEUE_UPLOAD;
  constexpr DWORD no_heap = WER_FAULT_REPORTING_FLAG_NOHEAP;
  const HANDLE current = GetCurrentProcess();
  DWORD flags = 0;
  const HRESULT initial = WerGetFlags(current, &flags);
  if (initial == HRESULT_FROM_WIN32(ERROR_NOT_FOUND)) flags = 0;
  if ((initial != S_OK && initial != HRESULT_FROM_WIN32(ERROR_NOT_FOUND)) || (flags & queue) != 0 ||
      WerSetFlags(flags | no_heap) != S_OK || WerGetFlags(current, &flags) != S_OK ||
      (flags & (no_heap | queue)) != no_heap) {
    napi_throw_error(env, nullptr, "The journal process WER heap policy could not be verified.");
    return nullptr;
  }
  return exports;
}
}  // namespace

NAPI_MODULE(winesnap_native_journal_wer, Initialize)
