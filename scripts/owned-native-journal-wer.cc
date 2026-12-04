#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <aclapi.h>
#include <winternl.h>
#include <cfapi.h>
#include <werapi.h>
#include <node_api.h>

#include <cstddef>
#include <cstring>
#include <string>

namespace {

constexpr DWORD werQueue = WER_FAULT_REPORTING_FLAG_QUEUE | WER_FAULT_REPORTING_FLAG_QUEUE_UPLOAD;
constexpr DWORD werNoHeap = WER_FAULT_REPORTING_FLAG_NOHEAP;

bool AllowedDumpKey(const wchar_t* path, REGSAM view, bool allowEmpty) {
  HKEY key = nullptr;
  const LSTATUS opened = RegOpenKeyExW(HKEY_LOCAL_MACHINE, path, 0, KEY_QUERY_VALUE | view, &key);
  if (opened == ERROR_FILE_NOT_FOUND) return true;
  if (opened != ERROR_SUCCESS) return false;
  DWORD values = 0;
  const bool safe = allowEmpty && RegQueryInfoKeyW(key, nullptr, nullptr, nullptr, nullptr,
      nullptr, nullptr, &values, nullptr, nullptr, nullptr, nullptr) == ERROR_SUCCESS && values == 0;
  RegCloseKey(key);
  return safe;
}

bool AllowedDumpView(REGSAM view) {
  const std::wstring localDumps = L"SOFTWARE\\Microsoft\\Windows\\Windows Error Reporting\\LocalDumps";
  return AllowedDumpKey(localDumps.c_str(), view, true) &&
      AllowedDumpKey((localDumps + L"\\node.exe").c_str(), view, false) &&
      AllowedDumpKey((localDumps + L"\\pwsh.exe").c_str(), view, false);
}

bool CheckPrivateProcessScope() {
  DWORD flags = 0;
  return WerGetFlags(GetCurrentProcess(), &flags) == S_OK &&
      (flags & (werNoHeap | werQueue)) == werNoHeap &&
      AllowedDumpView(KEY_WOW64_64KEY) && AllowedDumpView(KEY_WOW64_32KEY);
}

napi_value VerifyProcessScope(napi_env env, napi_callback_info) {
  napi_value result;
  return napi_get_boolean(env, CheckPrivateProcessScope(), &result) == napi_ok ? result : nullptr;
}

struct CheckedHandle {
  HANDLE value = INVALID_HANDLE_VALUE;
  ~CheckedHandle() {
    if (value && value != INVALID_HANDLE_VALUE) CloseHandle(value);
  }
};

struct SecurityDescriptor {
  PSECURITY_DESCRIPTOR value = nullptr;
  ~SecurityDescriptor() { if (value) LocalFree(value); }
};

bool OutsideCloudFiles(HANDLE directory) {
  using Query = decltype(&CfGetSyncRootInfoByHandle);
  static const Query check = [] {
    // Load only the OS copy, regardless of the staged working directory.
    const HMODULE module = LoadLibraryExW(L"CldApi.dll", nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32);
    if (!module) return Query(nullptr);
    const auto address = GetProcAddress(module, "CfGetSyncRootInfoByHandle");
    Query function = nullptr;
    static_assert(sizeof(address) == sizeof(function), "Cloud Files entry-point size");
    std::memcpy(&function, &address, sizeof(function));
    return function;
  }();
  CF_SYNC_ROOT_BASIC_INFO info{};
  return check &&
      check(directory, CF_SYNC_ROOT_INFO_BASIC, &info, sizeof(info), nullptr) ==
          HRESULT_FROM_WIN32(ERROR_CLOUD_FILE_NOT_UNDER_SYNC_ROOT);
}

bool PrivateAcl(HANDLE handle, PSID user, bool directory) {
  SecurityDescriptor descriptor;
  PSID owner = nullptr;
  PACL acl = nullptr;
  if (GetSecurityInfo(handle, SE_FILE_OBJECT, OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION,
      &owner, nullptr, &acl, nullptr, &descriptor.value) != ERROR_SUCCESS ||
      !owner || !EqualSid(owner, user) || !acl || !IsValidAcl(acl)) return false;
  SECURITY_DESCRIPTOR_CONTROL control = 0;
  DWORD revision = 0;
  if (!GetSecurityDescriptorControl(descriptor.value, &control, &revision) ||
      (directory && !(control & SE_DACL_PROTECTED))) return false;
  bool userInherits = false, systemInherits = false;
  constexpr BYTE inheritance = OBJECT_INHERIT_ACE | CONTAINER_INHERIT_ACE;
  for (DWORD i = 0; i < acl->AceCount; ++i) {
    void* raw = nullptr;
    if (!GetAce(acl, i, &raw)) return false;
    const auto ace = static_cast<ACCESS_ALLOWED_ACE*>(raw);
    if (ace->Header.AceType != ACCESS_ALLOWED_ACE_TYPE ||
        ace->Header.AceSize < offsetof(ACCESS_ALLOWED_ACE, SidStart) + sizeof(SID)) return false;
    auto sid = reinterpret_cast<SID*>(&ace->SidStart);
    if (GetSidLengthRequired(sid->SubAuthorityCount) >
        ace->Header.AceSize - offsetof(ACCESS_ALLOWED_ACE, SidStart) || !IsValidSid(sid)) return false;
    const bool own = EqualSid(sid, user) != FALSE;
    const bool system = IsWellKnownSid(sid, WinLocalSystemSid) != FALSE;
    if (!own && !system) return false;
    if (ace->Header.AceFlags == inheritance && (ace->Mask & FILE_ALL_ACCESS) == FILE_ALL_ACCESS) {
      userInherits |= own;
      systemInherits |= system;
    }
  }
  return !directory ? acl->AceCount > 0 : userInherits && systemInherits;
}

bool PrivateItem(const std::wstring& path, PSID user, bool directory) {
  CheckedHandle item{CreateFileW(path.c_str(), READ_CONTROL | FILE_READ_ATTRIBUTES,
      FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr, OPEN_EXISTING,
      FILE_FLAG_OPEN_REPARSE_POINT | FILE_FLAG_BACKUP_SEMANTICS, nullptr)};
  if (item.value == INVALID_HANDLE_VALUE) return !directory && GetLastError() == ERROR_FILE_NOT_FOUND;
  BY_HANDLE_FILE_INFORMATION info{};
  return GetFileInformationByHandle(item.value, &info) &&
      !(info.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) &&
      ((info.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) != 0) == directory &&
      (directory || info.nNumberOfLinks == 1) &&
      PrivateAcl(item.value, user, directory) && (!directory || OutsideCloudFiles(item.value));
}

napi_value VerifyWitnessScope(napi_env env, napi_callback_info info) {
  size_t argc = 1, size = 0;
  napi_value value;
  char16_t input[1024];
  if (napi_get_cb_info(env, info, &argc, &value, nullptr, nullptr) != napi_ok || argc != 1 ||
      napi_get_value_string_utf16(env, value, nullptr, 0, &size) != napi_ok ||
      size < 4 || size > 990 ||
      napi_get_value_string_utf16(env, value, input, 1024, &size) != napi_ok) {
    napi_throw_error(env, nullptr, "Invalid native witness path.");
    return nullptr;
  }
  const std::wstring path(input, input + size);
  bool verified = false;
  if (path[1] == L':' && path[2] == L'\\' && path.find(L'\0') == std::wstring::npos) {
    CheckedHandle token;
    alignas(TOKEN_USER) BYTE buffer[sizeof(TOKEN_USER) + SECURITY_MAX_SID_SIZE]{};
    DWORD length = 0;
    if (OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token.value) &&
        GetTokenInformation(token.value, TokenUser, buffer, sizeof(buffer), &length)) {
      PSID sid = reinterpret_cast<TOKEN_USER*>(buffer)->User.Sid;
      verified = PrivateItem(path, sid, true) &&
          PrivateItem(path + L"\\journal-witness.sqlite", sid, false) &&
          PrivateItem(path + L"\\journal-witness.sqlite-wal", sid, false) &&
          PrivateItem(path + L"\\journal-witness.sqlite-shm", sid, false);
    }
  }
  napi_value result;
  return napi_get_boolean(env, verified, &result) == napi_ok ? result : nullptr;
}

napi_value Initialize(napi_env env, napi_value exports) {
  const HANDLE current = GetCurrentProcess();
  DWORD flags = 0;
  const HRESULT initial = WerGetFlags(current, &flags);
  if (initial == HRESULT_FROM_WIN32(ERROR_NOT_FOUND)) flags = 0;
  if ((initial != S_OK && initial != HRESULT_FROM_WIN32(ERROR_NOT_FOUND)) || (flags & werQueue) != 0 ||
      WerSetFlags(flags | werNoHeap) != S_OK || !CheckPrivateProcessScope()) {
    napi_throw_error(env, nullptr, "The journal process diagnostic scope could not be verified.");
    return nullptr;
  }
  const napi_property_descriptor methods[] = {
    {"verifyProcessScope", nullptr, VerifyProcessScope, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"verifyWitnessScope", nullptr, VerifyWitnessScope, nullptr, nullptr, nullptr, napi_default, nullptr},
  };
  return napi_define_properties(env, exports, sizeof(methods) / sizeof(methods[0]), methods) == napi_ok
      ? exports : nullptr;
}
}  // namespace

NAPI_MODULE(winesnap_native_journal_wer, Initialize)
