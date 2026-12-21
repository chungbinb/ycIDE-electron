#pragma once
#include <functional>
#include <string>
#include <vector>

namespace yczip {
using Bytes = std::vector<unsigned char>;
using Progress = std::function<bool(int)>;

void useUtf8(bool enabled);

class Archive {
    std::wstring text;
    bool busy = false;
    template<class Operation> int run(Progress, Operation);
public:
    int compress(const wchar_t* source, const wchar_t* destination, Progress progress = nullptr);
    int compressBytes(const Bytes&, const wchar_t* destination, const wchar_t* filename, Progress progress = nullptr);
    int extract(const wchar_t* source, const wchar_t* destination, Progress progress = nullptr);
    const std::wstring& message() const { return text; }
};
inline Archive& object(Archive& archive) { return archive; }
Archive& object(const wchar_t* name);
}
