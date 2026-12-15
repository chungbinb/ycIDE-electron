#pragma once
#include <functional>
#include <string>
#include <vector>
#include <type_traits>

namespace ycpop {
using Bytes = std::vector<unsigned char>;
using Integers = std::vector<long long>;
using Texts = std::vector<std::wstring>;
using Callback = std::function<bool(int,int,int)>;

struct Attachment {
    std::wstring type, filename, encoding, name;
    bool embedded = false;
    Bytes data;
    int GetAttSize() const { return int(data.size()); }
    const std::wstring& GetAttType() const { return type; }
    const std::wstring& GetAttFilename() const { return filename; }
    const std::wstring& GetAttEncode() const { return encoding; }
    Bytes GetAttData() const { return data; }
    bool GetIsRelate() const { return embedded; }
    const std::wstring& GetName() const { return name; }
};

struct Mail {
    std::wstring from, sender, reply, subject, text, html, original;
    double date = 0;
    std::vector<Attachment> attachments;
    const std::wstring& GetSendAddress() const { return from; }
    const std::wstring& GetSubject() const { return subject; }
    double GetDate() const { return date; }
    const std::wstring& GetTextContent() const { return text; }
    int GetAttNum() const { return int(attachments.size()); }
    std::vector<Attachment> GetAttachment() const { return attachments; }
    const std::wstring& GetSenderName() const { return sender; }
    const std::wstring& GetReplyAddress() const { return reply; }
    const std::wstring& GetOriMessage() const { return original; }
    const std::wstring& GetHTMLContent() const { return html; }
};

Mail parse(const std::string& source);
bool connectMail(const wchar_t* address,int port,const wchar_t* user,const wchar_t* password,int timeout,int retries);
void disconnect();
bool stat(int& count,int& bytes);
bool sizes(int index,int& size,int total);
bool sizes(int index,Integers& values,int total);
Mail fetch(int index,int lines);
Mail top(int index,int lines);
std::wstring error();
bool mark(int index);
bool reset();
bool identifiers(int index, Texts& values);
bool setCallback(Callback cb);
bool proxy(int type,const wchar_t* address,int port,const wchar_t* user,const wchar_t* password);

template<class Target, class Convert> bool ids(int index,Target& output,Convert toArray) {
    Texts values;
    if (!identifiers(index,values)) return false;
    if constexpr (std::is_same_v<Target,Integers>) output = toArray(values);
    else output = values.empty() ? L"" : values.front().c_str();
    return true;
}
}
