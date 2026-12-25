#pragma once
#include <windows.h>
#include <objbase.h>
#include <filesystem>
#include <fstream>
#include <stdexcept>
#include <string>

// The SDK consumes image and help file paths. Only materialize resources
// compiled into this EXE, under a new directory owned by this process.
namespace yc_eui {
class ProjectAssets {
    std::filesystem::path root;
public:
    ProjectAssets() {
        GUID guid{};
        wchar_t name[40]{};
        if (FAILED(CoCreateGuid(&guid)) || !StringFromGUID2(guid, name, 40))
            throw std::runtime_error("Cannot allocate EUI asset directory");
        root = std::filesystem::temp_directory_path() / (std::wstring(L"yc-eui-") + name);
        if (!std::filesystem::create_directory(root))
            throw std::runtime_error("Cannot create EUI asset directory");
    }
    ~ProjectAssets() {
        std::error_code ec;
        std::filesystem::remove_all(root, ec);
    }
    std::string path(int id, const char* name) {
        const auto file = root / name;
        if (!std::filesystem::exists(file)) {
            auto res = FindResourceW(nullptr, MAKEINTRESOURCEW(id), MAKEINTRESOURCEW(10));
            auto data = res ? LoadResource(nullptr, res) : nullptr;
            auto ptr = data ? LockResource(data) : nullptr;
            if (!ptr) throw std::runtime_error("Missing EUI asset");
            std::ofstream stream(file, std::ios::binary);
            stream.write(static_cast<const char*>(ptr), SizeofResource(nullptr, res));
            stream.close();
            if (!stream) throw std::runtime_error("Cannot write EUI asset");
        }
        const auto path = file.u8string();
        return std::string(path.begin(), path.end());
    }
};
inline std::string projectAsset(int id, const char* name) {
    static ProjectAssets assets;
    return assets.path(id, name);
}
}
