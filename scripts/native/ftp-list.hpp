#pragma once
#include "numeric-array.hpp"
// This header is included only after the WinINet library implementation.
namespace ycbridge {
inline int directoryEntries(Frame& f) {
    std::vector<Text> names;
    std::vector<int> attributes, sizes;
    Slots dates;
    auto pattern=wide((void*)f.raw(0));
    int mask=int(f.raw(1));
    WIN32_FIND_DATAW item{};
    HINTERNET h=g_ftp ? FtpFindFirstFileW(g_ftp,pattern.empty()?L"*":pattern.c_str(),&item,INTERNET_FLAG_RELOAD,0) : nullptr;
    if(h){
        std::unique_ptr<void,decltype(&InternetCloseHandle)> closer(h,InternetCloseHandle);
        do {
            if(mask && !(item.dwFileAttributes & mask))continue;
            names.emplace_back(item.cFileName);
            attributes.push_back(int(item.dwFileAttributes));
            sizes.push_back(int(item.nFileSizeLow));
            SYSTEMTIME time{};
            double date=0;
            if(FileTimeToSystemTime(&item.ftLastWriteTime,&time))SystemTimeToVariantTime(&time,&date);
            long long bits;
            std::memcpy(&bits,&date,8);
            dates.push_back(bits);
        } while (InternetFindNextFileW(h,&item));
    }
    f.array(2,names);
    f.array(3,attributes);
    f.array(4,sizes);
    writeDoubles(f,5,dates);
    return int(names.size());
}
}
