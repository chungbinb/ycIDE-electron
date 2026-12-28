namespace yceapi {
static std::string narrowAscii(const wchar_t* s) {
    std::string out;
    if (!s) return out;
    for (; *s; ++s) out.push_back(*s < 128 ? char(*s) : '?');
    return out;
}
static bool regWriteValue(HKEY root, const wchar_t* sub, const wchar_t* name, const wchar_t* value) {
    HKEY key = nullptr;
    if (RegCreateKeyExW(root, sub, 0, nullptr, 0, KEY_SET_VALUE, nullptr, &key, nullptr) != ERROR_SUCCESS) return false;
    bool ok = RegSetValueExW(key, name, 0, REG_SZ, (const BYTE*)value, DWORD((std::wcslen(value) + 1) * sizeof(wchar_t))) == ERROR_SUCCESS;
    RegCloseKey(key);
    return ok;
}
static bool regDeleteValue(HKEY root, const wchar_t* sub, const wchar_t* name) {
    HKEY key = nullptr;
    if (RegOpenKeyExW(root, sub, 0, KEY_SET_VALUE, &key) != ERROR_SUCCESS) return false;
    bool ok = RegDeleteValueW(key, name) == ERROR_SUCCESS;
    RegCloseKey(key);
    return ok;
}
static bool regClearValues(HKEY root, const wchar_t* sub) {
    HKEY key = nullptr;
    if (RegOpenKeyExW(root, sub, 0, KEY_ALL_ACCESS, &key) != ERROR_SUCCESS) return false;
    bool ok = true;
    wchar_t name[512]{};
    for (;;) {
        DWORD size = DWORD(std::size(name));
        if (RegEnumValueW(key, 0, name, &size, nullptr, nullptr, nullptr, nullptr) != ERROR_SUCCESS) break;
        if (RegDeleteValueW(key, name) != ERROR_SUCCESS) ok = false;
    }
    RegCloseKey(key);
    return ok;
}
static bool clearFolderFiles(const wchar_t* folder) {
    std::wstring pattern = folder;
    if (!pattern.empty() && pattern.back() != L'\\') pattern += L'\\';
    pattern += L'*';
    WIN32_FIND_DATAW data{};
    HANDLE h = FindFirstFileW(pattern.c_str(), &data);
    if (h == INVALID_HANDLE_VALUE) return false;
    bool ok = true;
    do {
        if (data.cFileName[0] == L'.') continue;
        std::wstring path = pattern.substr(0, pattern.size() - 1) + data.cFileName;
        bool removed = (data.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY)
            ? RemoveDirectoryW(path.c_str()) != FALSE
            : DeleteFileW(path.c_str()) != FALSE;
        if (!removed) ok = false;
    } while (FindNextFileW(h, &data));
    FindClose(h);
    return ok;
}
static std::wstring specialFolder(int csidl) {
    wchar_t path[MAX_PATH]{};
    return SHGetFolderPathW(nullptr, csidl, nullptr, 0, path) == S_OK ? std::wstring(path) : L"";
}
static std::wstring toolbarGuid(const wchar_t* title) {
    unsigned long h = 2166136261UL;
    for (const wchar_t* p = title; *p; ++p) { h ^= (unsigned long)*p; h *= 16777619UL; }
    wchar_t buf[64]{};
    swprintf(buf, std::size(buf), L"{%08lX-0000-0000-0000-%012llX}",
        h & 0xffffffffUL, (unsigned long long)h * 2654435761ULL);
    return buf;
}

bool setAutoRun(const wchar_t* name, const wchar_t* path, int location) {
    if (!name || !*name || !path || !*path) return false;
    if (location == 1) {
        std::wstring dir = specialFolder(CSIDL_STARTUP);
        if (dir.empty()) return false;
        std::wstring target = dir + L"\\" + name + L".lnk";
        CoInitialize(nullptr);
        IShellLinkW* link = nullptr;
        if (CoCreateInstance(CLSID_ShellLink, nullptr, CLSCTX_INPROC_SERVER, IID_IShellLinkW, (void**)&link) != S_OK) return false;
        link->SetPath(path);
        IPersistFile* persist = nullptr;
        bool ok = link->QueryInterface(IID_IPersistFile, (void**)&persist) == S_OK;
        if (ok) { ok = persist->Save(target.c_str(), TRUE) >= 0; persist->Release(); }
        link->Release();
        return ok;
    }
    HKEY root = location == 2 ? HKEY_LOCAL_MACHINE : HKEY_CURRENT_USER;
    return regWriteValue(root, L"Software\\Microsoft\\Windows\\CurrentVersion\\Run", name, path);
}
bool cancelAutoRun(const wchar_t* name) {
    if (!name || !*name) return false;
    bool ok = false;
    if (regDeleteValue(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Run", name)) ok = true;
    if (regDeleteValue(HKEY_LOCAL_MACHINE, L"Software\\Microsoft\\Windows\\CurrentVersion\\Run", name)) ok = true;
    std::wstring dir = specialFolder(CSIDL_STARTUP);
    if (!dir.empty() && DeleteFileW((dir + L"\\" + name + L".lnk").c_str())) ok = true;
    return ok;
}
bool clearHistory(int kind) {
    static const wchar_t* keys[] = {
        L"Software\\Microsoft\\Internet Explorer\\TypedURLs",
        L"Software\\Microsoft\\Internet Explorer\\IntelliForms\\Storage2",
        L"Software\\Microsoft\\Internet Explorer\\IntelliForms\\SPW",
        L"Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\RecentDocs",
        L"",
        L"Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\RunMRU",
        L"Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Map Network Drive MRU",
        L"Software\\Microsoft\\Terminal Server Client\\Servers",
        nullptr
    };
    if (kind < 0 || kind > 9) return false;
    if (kind == 3) {
        std::wstring fav = specialFolder(CSIDL_FAVORITES);
        return !fav.empty() && clearFolderFiles(fav.c_str());
    }
    if (kind == 0 || kind == 9) {
        std::wstring hist = specialFolder(CSIDL_HISTORY);
        bool ok = !hist.empty() && clearFolderFiles(hist.c_str());
        if (regClearValues(HKEY_CURRENT_USER, L"Software\\Microsoft\\Internet Explorer\\TypedURLs")) ok = true;
        return ok;
    }
    if (kind == 4) {
        std::wstring cookies = specialFolder(CSIDL_COOKIES);
        return !cookies.empty() && clearFolderFiles(cookies.c_str());
    }
    const wchar_t* key = keys[kind];
    return key && *key && regClearValues(HKEY_CURRENT_USER, key);
}
bool addButtonToIE(const wchar_t* title, const wchar_t* icon, const wchar_t* action, const wchar_t* hotIcon, bool visible) {
    if (!title || !*title || !action || !*action) return false;
    std::wstring sub = L"Software\\Microsoft\\Internet Explorer\\Extensions\\" + toolbarGuid(title);
    HKEY key = nullptr;
    if (RegCreateKeyExW(HKEY_CURRENT_USER, sub.c_str(), 0, nullptr, 0, KEY_SET_VALUE, nullptr, &key, nullptr) != ERROR_SUCCESS) return false;
    auto set = [&](const wchar_t* name, const wchar_t* value) {
        if (value && *value) RegSetValueExW(key, name, 0, REG_SZ, (const BYTE*)value, DWORD((std::wcslen(value) + 1) * sizeof(wchar_t)));
    };
    set(L"ButtonText", title);
    set(L"Icon", icon);
    set(L"Exec", action);
    set(L"HotIcon", hotIcon && *hotIcon ? hotIcon : icon);
    DWORD flags = visible ? 1 : 0;
    RegSetValueExW(key, L"Flags", 0, REG_DWORD, (const BYTE*)&flags, sizeof(flags));
    RegCloseKey(key);
    return true;
}
bool deleteButtonFromIE(const wchar_t* title) {
    if (!title || !*title) return false;
    std::wstring sub = L"Software\\Microsoft\\Internet Explorer\\Extensions\\" + toolbarGuid(title);
    return RegDeleteTreeW(HKEY_CURRENT_USER, sub.c_str()) == ERROR_SUCCESS;
}
wstring remoteMac(const wchar_t* ip) {
    if (!ip || !*ip) return L"";
    WSAData wsa{};
    if (WSAStartup(MAKEWORD(2, 2), &wsa) != 0) return L"";
    unsigned long addr = inet_addr(narrowAscii(ip).c_str());
    unsigned char mac[8]{};
    ULONG len = sizeof(mac);
    bool ok = addr != INADDR_NONE && SendARP(addr, 0, (PULONG)mac, &len) == NO_ERROR && len >= 6;
    WSACleanup();
    if (!ok) return L"";
    wchar_t buf[32]{};
    swprintf(buf, std::size(buf), L"%02X-%02X-%02X-%02X-%02X-%02X",
        mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
    return buf;
}
vector<wstring> groups(const wchar_t* type) {
    vector<wstring> out;
    SERVER_INFO_100* buf = nullptr;
    DWORD read = 0, total = 0, resume = 0;
    NET_API_STATUS st = NetServerEnum(nullptr, 100, (BYTE**)&buf, MAX_PREFERRED_LENGTH, &read, &total,
        SV_TYPE_DOMAIN_ENUM, nullptr, &resume);
    if (st == NERR_Success || st == ERROR_MORE_DATA) {
        for (DWORD i = 0; i < read; ++i) {
            if (!buf[i].sv100_name) continue;
            if (!type || !*type || _wcsicmp(buf[i].sv100_name, type) == 0) out.emplace_back(buf[i].sv100_name);
        }
        NetApiBufferFree(buf);
    }
    return out;
}
vector<wstring> computers(const wchar_t* domain) {
    vector<wstring> out;
    SERVER_INFO_100* buf = nullptr;
    DWORD read = 0, total = 0, resume = 0;
    const DWORD kind = SV_TYPE_WORKSTATION | SV_TYPE_SERVER | SV_TYPE_DOMAIN_CTRL | SV_TYPE_DOMAIN_BAKCTRL;
    NET_API_STATUS st = NetServerEnum(nullptr, 100, (BYTE**)&buf, MAX_PREFERRED_LENGTH, &read, &total,
        kind, domain && *domain ? domain : nullptr, &resume);
    if (st == NERR_Success || st == ERROR_MORE_DATA) {
        for (DWORD i = 0; i < read; ++i) if (buf[i].sv100_name) out.emplace_back(buf[i].sv100_name);
        NetApiBufferFree(buf);
    }
    return out;
}
vector<wstring> shares(const wchar_t* server, int kind) {
    if (kind < 0 || kind > 2) return {};
    vector<wstring> out;
    SHARE_INFO_1* buf = nullptr;
    DWORD read = 0, total = 0, resume = 0;
    NET_API_STATUS st = NetShareEnum(const_cast<wchar_t*>(server && *server ? server : nullptr), 1, (BYTE**)&buf,
        MAX_PREFERRED_LENGTH, &read, &total, &resume);
    if (st != NERR_Success && st != ERROR_MORE_DATA) return out;
    for (DWORD i = 0; i < read; ++i) {
        DWORD t = buf[i].shi1_type;
        if ((kind == 1 && !(t & STYPE_DISKTREE)) || (kind == 2 && !(t & STYPE_PRINTQ))) continue;
        if (buf[i].shi1_netname) out.emplace_back(buf[i].shi1_netname);
    }
    NetApiBufferFree(buf);
    return out;
}
bool checkPort(int port, const wchar_t* ip) {
    if (port <= 0 || port > 65535) return false;
    WSAData wsa{};
    if (WSAStartup(MAKEWORD(2, 2), &wsa) != 0) return false;
    SOCKET s = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (s == INVALID_SOCKET) { WSACleanup(); return false; }
    u_long nonblock = 1;
    ioctlsocket(s, FIONBIO, &nonblock);
    sockaddr_in addr{};
    addr.sin_family = AF_INET;
    addr.sin_port = htons((u_short)port);
    std::string host = narrowAscii(ip && *ip ? ip : L"127.0.0.1");
    addr.sin_addr.s_addr = inet_addr(host.c_str());
    if (addr.sin_addr.s_addr == INADDR_NONE) {
        hostent* he = gethostbyname(host.c_str());
        if (he && he->h_length == 4 && he->h_addr_list[0]) memcpy(&addr.sin_addr, he->h_addr_list[0], 4);
    }
    bool ok = false;
    if (connect(s, (sockaddr*)&addr, sizeof(addr)) == 0) ok = true;
    else {
        fd_set writeSet;
        FD_ZERO(&writeSet);
        FD_SET(s, &writeSet);
        timeval tv{ 0, 200000 };
        if (select(0, nullptr, &writeSet, nullptr, &tv) > 0) {
            int err = 0;
            int len = sizeof(err);
            if (getsockopt(s, SOL_SOCKET, SO_ERROR, (char*)&err, &len) == 0 && err == 0) ok = true;
        }
    }
    closesocket(s);
    WSACleanup();
    return ok;
}
bool upPrivilege() {
    HANDLE token = nullptr;
    if (!OpenProcessToken(GetCurrentProcess(), TOKEN_ADJUST_PRIVILEGES | TOKEN_QUERY, &token)) return false;
    LUID luid{};
    bool ok = LookupPrivilegeValueW(nullptr, L"SeDebugPrivilege", &luid) != FALSE;
    if (ok) {
        TOKEN_PRIVILEGES tp{};
        tp.PrivilegeCount = 1;
        tp.Privileges[0].Luid = luid;
        tp.Privileges[0].Attributes = SE_PRIVILEGE_ENABLED;
        ok = AdjustTokenPrivileges(token, FALSE, &tp, 0, nullptr, nullptr) != FALSE && GetLastError() == ERROR_SUCCESS;
    }
    CloseHandle(token);
    return ok;
}
}
