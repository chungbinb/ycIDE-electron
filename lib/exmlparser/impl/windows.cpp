#include "../include/yc_exmlparser.hpp"
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <initguid.h>
#include <msxml6.h>
#include <wincrypt.h>
#include <algorithm>
#include <filesystem>
#include <fstream>
#include <sstream>
namespace ycxml {
struct Node {
    Text name,text;
    bool cdata=false;
    Node* parent=nullptr;
    std::vector<std::pair<Text,Text>> attrs;
    std::vector<std::shared_ptr<Node>> children;
    auto attr(const Text& key){return std::find_if(attrs.begin(),attrs.end(),[&](auto& pair){return pair.first==key;});}
};
template<class T> struct Com {
    T* p=nullptr;
    ~Com(){if(p)p->Release();}
    T* operator->(){return p;}
};
struct Apartment {
    HRESULT hr=CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED);
    ~Apartment(){if(SUCCEEDED(hr))CoUninitialize();}
};
static Text stringOf(IXMLDOMNode* n,bool name){
    BSTR s=nullptr;if(name)n->get_nodeName(&s);else n->get_text(&s);
    Text t=s?s:L"";SysFreeString(s);return t;
}
static std::shared_ptr<Node> readNode(IXMLDOMNode* src,Node* parent,int depth){
    if(depth>256)throw 1;
    auto n=std::make_shared<Node>();n->parent=parent;n->name=stringOf(src,true);
    Com<IXMLDOMNamedNodeMap> attrs;src->get_attributes(&attrs.p);
    if(attrs.p)for(;;){
        Com<IXMLDOMNode> a;if(attrs->nextNode(&a.p)!=S_OK)break;
        n->attrs.emplace_back(stringOf(a.p,true),stringOf(a.p,false));
    }
    Com<IXMLDOMNodeList> list;src->get_childNodes(&list.p);
    if(list.p)for(;;){
        Com<IXMLDOMNode> child;if(list->nextNode(&child.p)!=S_OK)break;
        DOMNodeType kind{};child->get_nodeType(&kind);
        if(kind==NODE_ELEMENT)n->children.push_back(readNode(child.p,n.get(),depth+1));
        if(kind==NODE_TEXT||kind==NODE_CDATA_SECTION){
            n->text+=stringOf(child.p,false);n->cdata|=kind==NODE_CDATA_SECTION;
        }
    }
    return n;
}
static bool valid(Text name){
    if(name.empty()||iswdigit(name[0])||name[0]==L'.'||name[0]==L'-')return false;
    for(wchar_t c:name)if(c<128&&!iswalnum(c)&&!wcschr(L"_:-.",c))return false;
    return true;
}
bool Tree::create(const wchar_t* name){
    if(!valid(name))return false;
    root=std::make_shared<Node>();root->name=name;return true;
}
bool Tree::load(const wchar_t* file){
    std::ifstream f(std::filesystem::path(file),std::ios::binary|std::ios::ate);
    if(!f||f.tellg()<1||f.tellg()>67108864)return false;
    Bytes b(size_t(f.tellg()));f.seekg(0);return f.read((char*)b.data(),b.size())&&load(b);
}
bool Tree::load(const Bytes& b){
    if(b.empty()||b.size()>67108864)return false;
    Apartment apartment;Com<IXMLDOMDocument2> doc;
    if(FAILED(CoCreateInstance(CLSID_DOMDocument60,nullptr,CLSCTX_INPROC_SERVER,IID_IXMLDOMDocument2,(void**)&doc.p)))return false;
    doc->put_async(VARIANT_FALSE);doc->put_resolveExternals(VARIANT_FALSE);doc->put_validateOnParse(VARIANT_FALSE);
    VARIANT v{};v.vt=VT_BOOL;v.boolVal=VARIANT_TRUE;
    auto prop=SysAllocString(L"ProhibitDTD");auto hr=doc->setProperty(prop,v);SysFreeString(prop);if(FAILED(hr))return false;
    v.vt=VT_ARRAY|VT_UI1;v.parray=SafeArrayCreateVector(VT_UI1,0,ULONG(b.size()));if(!v.parray)return false;
    memcpy(v.parray->pvData,b.data(),b.size());VARIANT_BOOL ok=0;
    hr=doc->load(v,&ok);VariantClear(&v);
    if(FAILED(hr)||!ok)return false;
    Com<IXMLDOMElement> e;if(doc->get_documentElement(&e.p)!=S_OK||!e.p)return false;
    try{root=readNode(e.p,nullptr,0);return true;}catch(...){return false;}
}
bool Tree::match(const wchar_t* pattern,const wchar_t* s){
    const wchar_t *star=nullptr,*mark=nullptr;
    while(*s){
        if(*pattern=='*'){star=pattern++;mark=s;}
        else if(*pattern=='?'||*pattern==*s){pattern++;s++;}
        else if(star){pattern=star+1;s=++mark;}
        else return false;
    }
    while(*pattern=='*')pattern++;return !*pattern;
}
using Nodes=std::vector<std::shared_ptr<Node>>;
static Nodes find(Tree& t,const wchar_t* path,bool many=false){
    if(!t.root)return {};
    Nodes current{t.root};std::wistringstream parts(path);Text part;bool first=true;
    while(std::getline(parts,part,L'/')){
        if(part.empty())continue;
        Nodes next;
        auto test=[&](const auto& n,size_t i){
            if(part[0]=='@'?part==L"@"+std::to_wstring(i):many?Tree::match(part.c_str(),n->name.c_str()):part==n->name)next.push_back(n);
        };
        if(first)test(t.root,1);
        else for(auto& parent:current){
            size_t i=0;for(auto& n:parent->children)test(n,++i);
        }
        if(next.empty())return {};
        if(!many)next.resize(1);
        first=false;current.swap(next);
    }
    return current;
}
Text Tree::get(int k,const wchar_t* path,const wchar_t* name,Status ok){
    auto v=find(*this,path);ok.set(false);if(v.empty())return {};
    auto& p=*v.front();ok.set(true);
    if(k==2){auto it=p.attr(name);if(it!=p.attrs.end())return it->second;ok.set(false);return {};}
    return k==1?p.text:p.name;
}
int Tree::count(const wchar_t* path,bool attrs,Status ok){
    auto v=find(*this,path);ok.set(!v.empty());return v.empty()?0:int(attrs?v[0]->attrs.size():v[0]->children.size());
}
std::vector<Text> Tree::list(const wchar_t* path,int kind,Status ok){
    auto v=find(*this,path,kind==2);std::vector<Text> out;ok.set(!v.empty());if(v.empty())return out;
    if(kind==2)for(auto& p:v)out.push_back(p->text);
    else if(kind)for(auto& a:v[0]->attrs)out.push_back(a.first);
    else for(auto& n:v[0]->children)out.push_back(n->name);
    return out;
}
bool Tree::insert(const wchar_t* path,const wchar_t* name,const wchar_t* text,bool cdata){
    auto v=find(*this,path);if(v.empty()||!valid(name))return false;
    int depth=0;for(auto q=v[0].get();q;q=q->parent)if(++depth>256)return false;
    auto p=std::make_shared<Node>();p->parent=v[0].get();p->name=name;p->text=text;p->cdata=cdata;
    v[0]->children.push_back(p);return true;
}
bool Tree::attr(const wchar_t* path,const wchar_t* key,const wchar_t* val,int op){
    auto v=find(*this,path);if(v.empty()||!valid(key))return false;
    auto& p=*v[0];auto it=p.attr(key);
    if(op==0){if(it!=p.attrs.end())return false;p.attrs.emplace_back(key,val);return true;}
    if(it==p.attrs.end())return false;
    if(op==1)p.attrs.erase(it);
    else if(op==2){if(!valid(val)||p.attr(val)!=p.attrs.end())return false;it->first=val;}
    else it->second=val;return true;
}
bool Tree::remove(const wchar_t* path,bool many){
    auto v=find(*this,path,many);if(v.empty()||!v[0]->parent)return false;
    for(auto& n:v){auto& items=n->parent->children;items.erase(std::remove(items.begin(),items.end(),n),items.end());}
    return true;
}
bool Tree::rename(const wchar_t* path,const wchar_t* name){
    auto v=find(*this,path);if(v.empty()||!valid(name))return false;v[0]->name=name;return true;
}
bool Tree::set(const wchar_t* path,const wchar_t* text,bool cdata,bool many){
    auto v=find(*this,path,many);for(auto& n:v){n->text=text;n->cdata=cdata;}return !v.empty();
}
Bytes Tree::bytes(const wchar_t* path,Status ok){
    bool exists=false;auto s=get(1,path,L"",&exists);ok.set(exists);if(!exists||s.empty())return {};
    DWORD n=0;ok.set(false);
    if(!CryptStringToBinaryW(s.c_str(),0,CRYPT_STRING_BASE64,nullptr,&n,nullptr,nullptr))return {};
    Bytes b(n);if(!CryptStringToBinaryW(s.c_str(),0,CRYPT_STRING_BASE64,b.data(),&n,nullptr,nullptr))return {};
    ok.set(true);return b;
}
bool Tree::putBinary(const wchar_t* path,const Bytes& b){
    if(b.empty())return set(path,L"",false,false);
    DWORD flags=CRYPT_STRING_BASE64|CRYPT_STRING_NOCRLF,n=0;
    if(!CryptBinaryToStringW(b.data(),DWORD(b.size()),flags,nullptr,&n))return false;
    Text s(n,0);return CryptBinaryToStringW(b.data(),DWORD(b.size()),flags,s.data(),&n)&&set(path,s.c_str(),false,false);
}
static Text escape(const Text& s){
    Text out;for(auto c:s)switch(c){
    case '&':out+=L"&amp;";break;case '<':out+=L"&lt;";break;case '>':out+=L"&gt;";break;
    case '"':out+=L"&quot;";break;default:out+=c;}
    return out;
}
static void render(Text& s,Node& n,const Text& nl,const Text& tab,Text pad){
    s+=pad+L"<"+n.name;
    for(auto& [k,v]:n.attrs)s+=L" "+k+L"=\""+escape(v)+L"\"";
    s+=L">";
    if(n.cdata&&n.text.find(L"]]>")==Text::npos)s+=L"<![CDATA["+n.text+L"]]>";
    else s+=escape(n.text);
    for(auto& child:n.children){s+=nl;render(s,*child,nl,tab,pad+tab);}
    if(!n.children.empty())s+=nl+pad;
    s+=L"</"+n.name+L">";
}
Bytes Tree::data(const wchar_t* encoding,const wchar_t* nl,const wchar_t* tab,Status ok){
    ok.set(false);if(!root)return {};
    int cp=!_wcsicmp(encoding,L"utf-8")||!_wcsicmp(encoding,L"utf8")?65001:
        !_wcsicmp(encoding,L"gb18030")?54936:!_wcsicmp(encoding,L"gb2312")||!_wcsicmp(encoding,L"gbk")?936:0;
    if(!cp)return {};
    Text s=Text(L"<?xml version=\"1.0\" encoding=\"")+encoding+L"\"?>"+nl;
    render(s,*root,nl,*nl?tab:L"",L"");
    int n=WideCharToMultiByte(cp,0,s.data(),int(s.size()),nullptr,0,nullptr,nullptr);if(!n)return {};
    Bytes b(n);ok.set(WideCharToMultiByte(cp,0,s.data(),int(s.size()),(char*)b.data(),n,nullptr,nullptr)==n);return b;
}
bool Tree::save(const wchar_t* path,const wchar_t* enc,const wchar_t* nl,const wchar_t* tab){
    bool ok=false;auto b=data(enc,nl,tab,&ok);if(!ok)return false;
    std::ofstream file(std::filesystem::path(path),std::ios::binary);return bool(file.write((char*)b.data(),b.size()));
}
}
