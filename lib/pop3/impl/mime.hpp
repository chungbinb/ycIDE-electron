#pragma once
// 仅解析邮件内容。HTML 作为文本返回，附件只保留在内存中。
#include "../include/yc_pop3.hpp"
#include <windows.h>
#include <oleauto.h>
#include <wincrypt.h>
#include <algorithm>
#include <cctype>
#include <cstdio>
#include <map>
#include <sstream>
#include <utility>

namespace ycpop {
namespace mime {
using std::string;
using std::wstring;
using Headers = std::map<string,string>;

inline string trim(const string& s) {
    size_t a=s.find_first_not_of(" \r\n\t"),b=s.find_last_not_of(" \r\n\t");
    return a==string::npos ? "" : s.substr(a,b-a+1);
}
inline string lower(string s) {
    for (auto& ch : s) if (ch>='A' && ch<='Z') ch+=32;
    return s;
}
inline string utf8(const wchar_t* w) {
    if (!w || !*w) return {};
    int size = int(std::wcslen(w));
    int n = WideCharToMultiByte(CP_UTF8,0,w,size,nullptr,0,nullptr,nullptr);
    string s(n,'\0');
    WideCharToMultiByte(CP_UTF8,0,w,size,s.data(),n,nullptr,nullptr);
    return s;
}
inline wstring decode(const string& s,string charset={}) {
    if (s.empty()) return {};
    charset=lower(trim(charset));
    if (charset=="utf-16" || charset=="utf-16le" || charset=="utf-16be") {
        wstring result;
        bool big = charset=="utf-16be" || s.compare(0,2,"\xfe\xff")==0;
        for (size_t i=0; i+1<s.size(); i+=2) {
            auto c = wchar_t((uint8_t(s[i+big]))|(uint8_t(s[i+!big])<<8));
            if (c!=0xfeff) result+=c;
        }
        return result;
    }
    UINT cp = CP_UTF8;
    if (charset=="gbk" || charset=="gb2312" || charset=="gb_2312-80" || charset=="gb18030" || charset=="cp936") cp=54936;
    else if (charset=="big5") cp=950;
    else if (charset=="iso-8859-1") cp=28591;
    else if (charset=="windows-1252") cp=1252;
    else if (charset=="shift_jis" || charset=="shift-jis") cp=932;
    else if (charset=="iso-2022-jp") cp=50220;
    else if (charset=="euc-kr") cp=51949;
    else if (charset.empty() && !MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,s.data(),int(s.size()),nullptr,0)) cp=54936;
    int n = MultiByteToWideChar(cp,0,s.data(),int(s.size()),nullptr,0);
    wstring out(n,0);
    if (n) MultiByteToWideChar(cp,0,s.data(),int(s.size()),out.data(),n);
    if (!out.empty() && out.front()==0xfeff) out.erase(0,1);
    return out;
}
inline string base64(const string& text) {
    DWORD n=0;
    if (text.empty() || !CryptStringToBinaryA(text.data(),DWORD(text.size()),CRYPT_STRING_BASE64,nullptr,&n,nullptr,nullptr)) return {};
    string result(n,0);
    if (!CryptStringToBinaryA(text.data(),DWORD(text.size()),CRYPT_STRING_BASE64,(BYTE*)result.data(),&n,nullptr,nullptr)) return {};
    result.resize(n);
    return result;
}
inline int hex(char c) {
    return c>='0' && c<='9' ? c-'0' : c>='a' && c<='f' ? c-'a'+10 : c>='A' && c<='F' ? c-'A'+10 : -1;
}
inline string quoted(const string& text,bool word=false,char escape='=') {
    string out;
    for (size_t i=0; i<text.size(); ++i) {
        if (text[i]==escape) {
            if (escape=='=' && text.compare(i,3,"=\r\n")==0) { i+=2; continue; }
            if (escape=='=' && text.compare(i,2,"=\n")==0) { ++i; continue; }
            if (i+2<text.size()) {
                int a=hex(text[i+1]), b=hex(text[i+2]);
                if (a>=0 && b>=0) { out+=char(a*16+b); i+=2; continue; }
            }
        }
        out += (word && text[i]=='_') ? ' ' : text[i];
    }
    return out;
}
inline wstring header(const string& value) {
    wstring result;
    size_t cursor=0;
    bool previous=false;
    while (cursor<value.size()) {
        size_t begin=value.find("=?",cursor);
        if (begin==string::npos) break;
        size_t a=value.find('?',begin+2);
        if (a==string::npos || a+2>=value.size() || value[a+2]!='?') break;
        char enc=char(std::tolower((unsigned char)value[a+1]));
        size_t b=value.find("?=",a+3);
        if ((enc!='b' && enc!='q') || b==string::npos) break;
        auto prefix=value.substr(cursor,begin-cursor);
        if (!previous || !trim(prefix).empty()) result+=decode(prefix);
        auto text=value.substr(a+3,b-a-3);
        result+=decode(enc=='b' ? base64(text) : quoted(text,true),value.substr(begin+2,a-begin-2));
        cursor=b+2;
        previous=true;
    }
    return result+decode(value.substr(cursor));
}
inline Headers fields(const string& source,size_t& body) {
    Headers result;
    string key;
    body=0;
    while (body<source.size()) {
        size_t next=source.find('\n',body);
        auto row=source.substr(body,next==string::npos ? string::npos : next-body);
        body=next==string::npos ? source.size() : next+1;
        if (!row.empty() && row.back()=='\r') row.pop_back();
        if (row.empty()) break;
        if (row[0]==' ' || row[0]=='\t') {
            if (!key.empty()) result[key]+=" "+trim(row);
            continue;
        }
        size_t colon=row.find(':');
        if (colon==string::npos) { key.clear(); continue; }
        key=lower(trim(row.substr(0,colon)));
        if (!result.count(key)) result[key]=trim(row.substr(colon+1));
    }
    return result;
}

struct Content {
    string kind;
    Headers params;
    explicit Content(const string& line) {
        auto pos=line.find(';');
        kind=lower(trim(line.substr(0,pos)));
        while (pos!=string::npos && pos<line.size()) {
            auto eq=line.find('=',pos+1);
            if (eq==string::npos) break;
            auto key=lower(trim(line.substr(pos+1,eq-pos-1)));
            size_t i=line.find_first_not_of(" \t",eq+1);
            if (i==string::npos) break;
            string v;
            if (line[i]=='"') {
                for (++i; i<line.size() && line[i]!='"'; ++i) {
                    if (line[i]=='\\' && i+1<line.size() && (line[i+1]=='"' || line[i+1]=='\\')) ++i;
                    v+=line[i];
                }
                pos=line.find(';',i);
            } else {
                pos=line.find(';',i);
                v=trim(line.substr(i,pos-i));
            }
            params[key]=v;
        }
    }
    wstring name(const string& key) const {
        string v;
        bool encoded=false;
        if (auto it=params.find(key+"*"); it!=params.end()) { v=it->second; encoded=true; }
        else if (auto it=params.find(key); it!=params.end()) v=it->second;
        else for (int i=0; i<100; ++i) {
            auto k=key+"*"+std::to_string(i);
            auto it=params.find(k+"*");
            if (it!=params.end()) encoded=true;
            else it=params.find(k);
            if (it==params.end()) break;
            v+=it->second;
        }
        if (!encoded) return header(v);
        size_t a=v.find('\''), b=a==string::npos ? a : v.find('\'',a+1);
        if (b==string::npos) return decode(quoted(v,false,'%'));
        return decode(quoted(v.substr(b+1),false,'%'),v.substr(0,a));
    }
};

inline double date(string value) {
    auto comma=value.find(',');
    if (comma!=string::npos) value=value.substr(comma+1);
    int day=0, year=0, h=0, min=0, sec=0;
    string mon, time, zone;
    std::istringstream stream(value);
    if (!(stream>>day>>mon>>year>>time) || std::sscanf(time.c_str(),"%d:%d:%d",&h,&min,&sec)<2) return 0;
    stream>>zone;
    const string months="janfebmaraprmayjunjulaugsepoctnovdec";
    size_t index=months.find(lower(mon));
    if (mon.size()!=3 || index==string::npos || index%3) return 0;
    if (year>=0 && year<100) year+=year<50 ? 2000 : 1900;
    if (year<100 || year>9999 || day<1 || day>31 || h<0 || h>23 || min<0 || min>59 || sec<0 || sec>59) return 0;
    SYSTEMTIME st{};
    st.wYear=WORD(year); st.wMonth=WORD(index/3+1); st.wDay=WORD(day);
    st.wHour=WORD(h); st.wMinute=WORD(min); st.wSecond=WORD(sec);
    double valueDate=0;
    if (!SystemTimeToVariantTime(&st,&valueDate)) return 0;
    int offset=0;
    if (zone.size()==5 && (zone[0]=='+' || zone[0]=='-') && zone.find_first_not_of("0123456789",1)==string::npos) {
        int n=std::atoi(zone.c_str()+1);
        if (n/100<24 && n%100<60) offset=(zone[0]=='-'?-1:1)*((n/100)*60+n%100);
    }
    valueDate-=offset/1440.;
    SYSTEMTIME utc{},local{};
    if ((!zone.empty()) && VariantTimeToSystemTime(valueDate,&utc) &&
        SystemTimeToTzSpecificLocalTime(nullptr,&utc,&local)) SystemTimeToVariantTime(&local,&valueDate);
    return valueDate;
}
inline void address(const string& source, wstring& email, wstring& name) {
    size_t a=source.rfind('<'), b=source.rfind('>');
    if (a==string::npos || b==string::npos || a>=b) { email=header(trim(source)); return; }
    email=decode(trim(source.substr(a+1,b-a-1)));
    string display=trim(source.substr(0,a));
    if (display.size()>1 && display.front()=='"' && display.back()=='"') display=display.substr(1,display.size()-2);
    name=header(display);
}
inline void part(Mail& mail,const string& source,int depth,bool related,int& pieces) {
    if (depth>24 || ++pieces>4096) return;
    size_t body;
    auto f=fields(source,body);
    if (!depth) {
        mail.subject=header(f["subject"]);
        mail.date=date(f["date"]);
        address(f["from"],mail.from,mail.sender);
        wstring unused;
        address(f["reply-to"],mail.reply,unused);
    }
    Content type(f["content-type"]), disposition(f["content-disposition"]);
    if (type.kind.empty()) type.kind="text/plain";
    string boundary=type.params["boundary"];
    if (type.kind.rfind("multipart/",0)==0 && !boundary.empty()) {
        auto marker="--"+boundary;
        size_t begin=string::npos;
        for (size_t i=body; i<source.size() && pieces<4096;) {
            auto end=source.find('\n',i);
            const bool eof=end==string::npos;
            if (source.compare(i,marker.size(),marker)==0) {
                auto suffix=trim(source.substr(i+marker.size(),eof?string::npos:end-i-marker.size()));
                if (suffix.empty() || suffix=="--") {
                    if (begin!=string::npos) {
                        size_t stop=i;
                        if (stop>begin && source[stop-1]=='\n') --stop;
                        if (stop>begin && source[stop-1]=='\r') --stop;
                        part(mail,source.substr(begin,stop-begin),depth+1,related||type.kind=="multipart/related",pieces);
                    }
                    if (suffix=="--" || eof) return;
                    begin=end+1;
                }
            }
            if (eof) break;
            i=end+1;
        }
        if (begin!=string::npos) part(mail,source.substr(begin),depth+1,related||type.kind=="multipart/related",pieces);
        return;
    }
    auto enc=lower(trim(f["content-transfer-encoding"]));
    string raw=source.substr(body);
    if (enc=="base64") raw=base64(raw);
    else if (enc=="quoted-printable") raw=quoted(raw);
    auto filename=disposition.name("filename");
    if (filename.empty()) filename=type.name("name");
    if (filename.empty() && disposition.kind!="attachment" && (type.kind=="text/plain" || type.kind=="text/html")) {
        auto& content=type.kind=="text/plain" ? mail.text : mail.html;
        if (!content.empty()) content+=L"\r\n";
        content+=decode(raw,type.params["charset"]);
        return;
    }
    Attachment item;
    item.type=decode(type.kind);
    item.filename=filename;
    item.encoding=decode(enc);
    string cid=trim(f["content-id"]);
    if (cid.size()>1 && cid.front()=='<' && cid.back()=='>') cid=cid.substr(1,cid.size()-2);
    item.embedded=disposition.kind=="inline" || (related && disposition.kind!="attachment") || !cid.empty();
    item.name=cid.empty()?item.filename:decode(cid);
    item.data.assign(raw.begin(),raw.end());
    mail.attachments.push_back(std::move(item));
}
}
Mail parse(const std::string& source) {
    Mail mail;
    if (source.size()>64*1024*1024) return mail;
    mail.original=mime::decode(source);
    int parts=0;
    mime::part(mail,source,0,false,parts);
    return mail;
}
}
