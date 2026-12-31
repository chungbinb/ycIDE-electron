#pragma once
#include <windows.h>
#include <oleauto.h>
#include <olectl.h>
#include <string>
#include <vector>
#include <algorithm>
#include <map>
#include <memory>
#include <type_traits>

namespace yc_automation {
struct Field { std::wstring 名称; int 类型=3, 最大文本长度=0; };
using Bytes=std::vector<unsigned char>;
struct Apartment {
  HRESULT hr=CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED);
  ~Apartment(){if(SUCCEEDED(hr))CoUninitialize();}
};
inline void init(){static thread_local Apartment apt;}
struct Font {
  int 角度=0,字体大小=10;
  bool 加粗=false,倾斜=false,删除线=false,下划线=false;
  std::wstring 字体名称=L"宋体";
};
struct Value {
  VARIANT v;
  std::wstring error;
  Value(){VariantInit(&v);}
  Value(const Value& other):Value(){VariantCopy(&v,const_cast<VARIANT*>(&other.v));}
  Value& operator=(const Value& other){
    if(this!=&other){VariantClear(&v);VariantCopy(&v,const_cast<VARIANT*>(&other.v));}
    return *this;
  }
  ~Value(){VariantClear(&v);}
  Value(bool x):Value(){v.vt=VT_BOOL;v.boolVal=x?VARIANT_TRUE:VARIANT_FALSE;}
  Value(int x):Value(){v.vt=VT_I4;v.lVal=x;}
  Value(long long x):Value(){v.vt=VT_I8;v.llVal=x;}
  Value(double x):Value(){v.vt=VT_R8;v.dblVal=x;}
  Value(const wchar_t* x):Value(){v.vt=VT_BSTR;v.bstrVal=SysAllocString(x?x:L"");}
  Value(const Bytes& b):Value(){
    auto a=SafeArrayCreateVector(VT_UI1,0,ULONG(b.size()));
    if(a){v.vt=VT_ARRAY|VT_UI1;v.parray=a;if(!b.empty())memcpy(a->pvData,b.data(),b.size());}
  }
  void clear(){VariantClear(&v);VariantInit(&v);error.clear();}
  IDispatch* dispatch()const{return v.vt==VT_DISPATCH?v.pdispVal:nullptr;}
  Value as(VARTYPE type)const{
    Value out;
    if(type==VT_VARIANT)return *this;
    if(type==VT_DISPATCH && v.vt==VT_UNKNOWN && v.punkVal){
      if(SUCCEEDED(v.punkVal->QueryInterface(IID_IDispatch,(void**)&out.v.pdispVal)))out.v.vt=VT_DISPATCH;
    }else VariantChangeType(&out.v,const_cast<VARIANT*>(&v),0,type);
    return out;
  }
  std::wstring text()const{auto t=as(VT_BSTR);return t.v.bstrVal?std::wstring(t.v.bstrVal,SysStringLen(t.v.bstrVal)):L"";}
  int integer()const{return as(VT_I4).v.lVal;}
  double number()const{return as(VT_R8).v.dblVal;}
  bool truth()const{return as(VT_BOOL).v.boolVal!=0;}
  Bytes bytes()const{
    if(v.vt!=(VT_ARRAY|VT_UI1)||!v.parray||v.parray->cDims!=1)return {};
    auto p=(unsigned char*)v.parray->pvData;
    return p?Bytes(p,p+v.parray->rgsabound[0].cElements):Bytes{};
  }
  static VARTYPE vt(int type){
    static const VARTYPE types[]={VT_EMPTY,VT_R8,VT_BSTR,VT_BOOL,VT_DATE,VT_DISPATCH,VT_ERROR,VT_VARIANT};
    return type>=0&&type<8?types[type]:VT_EMPTY;
  }
  int type()const{
    int base=v.vt&VT_TYPEMASK;
    int k=base==VT_EMPTY?0:base==VT_BSTR?2:base==VT_BOOL?3:base==VT_DATE?4:
      base==VT_DISPATCH||base==VT_UNKNOWN?5:base==VT_ERROR?6:base==VT_VARIANT?7:
      base==VT_NULL?-1:1;
    return (v.vt&VT_ARRAY)&&k>0?k+6:k;
  }
  bool array(int kind,int n){
    if(n<0||kind<1||kind>7)return false;
    auto a=SafeArrayCreateVector(vt(kind),0,n);
    if(!a)return false;
    clear();v.vt=VT_ARRAY|vt(kind);v.parray=a;return true;
  }
  int length()const{return (v.vt&VT_ARRAY)&&v.parray&&v.parray->cDims==1?int(v.parray->rgsabound[0].cElements):0;}
  Value at(int i)const{
    if(!i)return *this;
    if(i<1||i>length())return {};
    LONG index=v.parray->rgsabound[0].lLbound+i-1;
    Value out;auto t=v.vt&VT_TYPEMASK;
    if(t!=VT_VARIANT)out.v.vt=t;
    if(FAILED(SafeArrayGetElement(v.parray,&index,t==VT_VARIANT?(void*)&out.v:(void*)&out.v.llVal)))return {};
    return out;
  }
  bool set(const Value& value,int i){
    if(!i){*this=value;return true;}
    if(i<1||i>length())return false;
    LONG index=v.parray->rgsabound[0].lLbound+i-1;
    auto t=v.vt&VT_TYPEMASK;
    auto item=value.as(t);
    if(t!=VT_VARIANT&&item.v.vt!=t)return false;
    void* p=t==VT_VARIANT?(void*)&item.v:t==VT_BSTR?(void*)item.v.bstrVal:
      t==VT_DISPATCH?(void*)item.v.pdispVal:t==VT_UNKNOWN?(void*)item.v.punkVal:(void*)&item.v.llVal;
    return SUCCEEDED(SafeArrayPutElement(v.parray,&index,p));
  }
  bool create(const std::wstring& name,bool active){
    init();clear();CLSID cls{};
    HRESULT hr=name.empty()?E_INVALIDARG:name.front()==L'{'?CLSIDFromString(name.c_str(),&cls):CLSIDFromProgID(name.c_str(),&cls);
    IDispatch* obj=nullptr;
    if(SUCCEEDED(hr)){
      if(active){
        IUnknown* unk=nullptr;hr=GetActiveObject(cls,nullptr,&unk);
        if(SUCCEEDED(hr)){hr=unk->QueryInterface(IID_IDispatch,(void**)&obj);unk->Release();}
      }else hr=CoCreateInstance(cls,nullptr,CLSCTX_INPROC_SERVER|CLSCTX_LOCAL_SERVER,IID_IDispatch,(void**)&obj);
    }
    if(FAILED(hr)){error=L"HRESULT "+std::to_wstring(hr);return false;}
    v.vt=VT_DISPATCH;v.pdispVal=obj;return true;
  }
  Value invoke(const std::wstring& member,WORD flags,const std::vector<Value>& args){
    error.clear();Value result;
    auto d=dispatch();
    if(!d){error=L"对象为空";return result;}
    auto s=const_cast<wchar_t*>(member.c_str());
    DISPID id;
    HRESULT hr=d->GetIDsOfNames(IID_NULL,&s,1,LOCALE_USER_DEFAULT,&id);
    if(SUCCEEDED(hr)){
      std::vector<VARIANTARG> params;
      for(size_t i=args.size();i>1;--i)params.push_back(args[i-1].v);
      DISPID put=DISPID_PROPERTYPUT;
      DISPPARAMS dp{params.data(),nullptr,UINT(params.size()),0};
      if(flags==DISPATCH_PROPERTYPUT||flags==DISPATCH_PROPERTYPUTREF){dp.rgdispidNamedArgs=&put;dp.cNamedArgs=1;}
      EXCEPINFO ex{};UINT bad=0;
      hr=d->Invoke(id,IID_NULL,LOCALE_USER_DEFAULT,flags,&dp,&result.v,&ex,&bad);
      if(ex.pfnDeferredFillIn)ex.pfnDeferredFillIn(&ex);
      if(FAILED(hr)&&ex.bstrDescription)error=ex.bstrDescription;
      SysFreeString(ex.bstrDescription);SysFreeString(ex.bstrSource);SysFreeString(ex.bstrHelpFile);
    }
    if(FAILED(hr)&&error.empty())error=L"HRESULT "+std::to_wstring(hr);
    return result;
  }
  bool createFont(const Font& font){
    init();clear();
    FONTDESC desc{};
    desc.cbSizeofstruct=sizeof(desc);desc.lpstrName=const_cast<wchar_t*>(font.字体名称.c_str());
    desc.cySize.int64=static_cast<LONGLONG>(font.字体大小)*10000;
    desc.sWeight=font.加粗?FW_BOLD:FW_NORMAL;desc.sCharset=DEFAULT_CHARSET;
    desc.fItalic=font.倾斜;desc.fUnderline=font.下划线;desc.fStrikethrough=font.删除线;
    IDispatch* result=nullptr;
    HRESULT hr=OleCreateFontIndirect(&desc,IID_IDispatch,(void**)&result);
    if(FAILED(hr)){error=L"HRESULT "+std::to_wstring(hr);return false;}
    v.vt=VT_DISPATCH;v.pdispVal=result;return true;
  }
  Font getFont(){
    error.clear();
    Font result;
    IFont* font=nullptr;
    if(!dispatch()||FAILED(dispatch()->QueryInterface(IID_IFont,(void**)&font))){
      error=L"对象不是 COM 字体";return result;
    }
    BSTR name=nullptr;
    if(SUCCEEDED(font->get_Name(&name))&&name){result.字体名称=name;SysFreeString(name);}
    CY size{};BOOL flag=FALSE;
    if(SUCCEEDED(font->get_Size(&size)))result.字体大小=int(size.int64/10000);
    if(SUCCEEDED(font->get_Bold(&flag)))result.加粗=flag;
    if(SUCCEEDED(font->get_Italic(&flag)))result.倾斜=flag;
    if(SUCCEEDED(font->get_Strikethrough(&flag)))result.删除线=flag;
    if(SUCCEEDED(font->get_Underline(&flag)))result.下划线=flag;
    font->Release();return result;
  }
  Value call(int op,const std::vector<Value>& args){
    auto arg=[&](size_t i)->Value{return i<args.size()?args[i]:Value{};};
    switch(op){
      case 582:case 608:*this=arg(0);return {};
      case 583:case 584:return create(arg(0).text(),op==584);
      case 585:case 609:clear();return {};
      case 586:return !(dispatch()||(v.vt==VT_UNKNOWN&&v.punkVal));
      case 587:return dispatch()==arg(0).dispatch();
      case 621:{
        init();
        Value source=arg(0);
        auto name=arg(1).text();
        clear();
        IUnknown* object=source.v.vt==VT_UNKNOWN?source.v.punkVal:source.dispatch();
        if(!object)return false;
        IID iid=IID_IDispatch;
        if(name==L"IUnknown")iid=IID_IUnknown;
        else if(!name.empty()&&name!=L"IDispatch"&&FAILED(IIDFromString(name.c_str(),&iid))){
          IDispatch* d=source.dispatch();
          ITypeInfo* info=nullptr;
          if(!d||FAILED(d->GetTypeInfo(0,LOCALE_USER_DEFAULT,&info)))return false;
          ITypeLib* lib=nullptr;UINT index=0;
          auto hr=info->GetContainingTypeLib(&lib,&index);info->Release();
          if(FAILED(hr))return false;
          bool found=false;
          for(UINT i=0;i<lib->GetTypeInfoCount()&&!found;++i){
            BSTR entry=nullptr;
            lib->GetDocumentation(i,&entry,nullptr,nullptr,nullptr);
            if(entry&&name==entry&&SUCCEEDED(lib->GetTypeInfo(i,&info))){
              TYPEATTR* attr=nullptr;
              if(SUCCEEDED(info->GetTypeAttr(&attr))){
                iid=attr->guid;found=true;info->ReleaseTypeAttr(attr);
              }
              info->Release();
            }
            SysFreeString(entry);
          }
          lib->Release();
          if(!found)return false;
        }
        IUnknown* result=nullptr;
        if(FAILED(object->QueryInterface(iid,(void**)&result)))return false;
        if(IsEqualIID(iid,IID_IDispatch)){
          v.vt=VT_DISPATCH;v.pdispVal=static_cast<IDispatch*>(result);
        }else{
          v.vt=VT_UNKNOWN;v.punkVal=result;
        }
        return true;
      }
      case 607:{
        ITypeInfo* info=nullptr;
        if(!dispatch()||FAILED(dispatch()->GetTypeInfo(0,LOCALE_USER_DEFAULT,&info)))return {};
        TYPEATTR* attr=nullptr;
        std::wstring report;
        if(SUCCEEDED(info->GetTypeAttr(&attr))){
          for(UINT i=0;i<attr->cFuncs;++i){
            FUNCDESC* fn=nullptr;
            if(FAILED(info->GetFuncDesc(i,&fn)))continue;
            if(!(fn->wFuncFlags&(FUNCFLAG_FHIDDEN|FUNCFLAG_FRESTRICTED))){
              std::vector<BSTR> names(fn->cParams+1,nullptr);UINT count=0;
              info->GetNames(fn->memid,names.data(),UINT(names.size()),&count);
              if(count){
                report+=fn->invkind==INVOKE_FUNC?L"方法 ":fn->invkind==INVOKE_PROPERTYGET?L"读取 ":L"写入 ";
                report+=names[0];report+=L" (";
                for(int j=0;j<fn->cParams;++j){
                  if(j)report+=L", ";
                  report+=unsigned(j+1)<count?std::wstring(names[j+1]):L"参数"+std::to_wstring(j+1);
                }
                report+=L")\r\n";
              }
              for(auto item:names)SysFreeString(item);
            }
            info->ReleaseFuncDesc(fn);
          }
          info->ReleaseTypeAttr(attr);
        }
        info->Release();
        MessageBoxW(GetActiveWindow(),report.c_str(),L"COM 对象调用格式",MB_OK);
        return {};
      }
      case 602:{
        init();clear();auto b=arg(0).bytes();
        if(b.empty())return false;
        IStream* stream=nullptr;
        if(FAILED(CreateStreamOnHGlobal(nullptr,TRUE,&stream)))return false;
        LARGE_INTEGER start{};IDispatch* pic=nullptr;
        auto hr=stream->Write(b.data(),ULONG(b.size()),nullptr);
        if(SUCCEEDED(hr))hr=stream->Seek(start,STREAM_SEEK_SET,nullptr);
        if(SUCCEEDED(hr))hr=OleLoadPicture(stream,LONG(b.size()),FALSE,IID_IDispatch,(void**)&pic);
        stream->Release();
        if(FAILED(hr))return false;
        v.vt=VT_DISPATCH;v.pdispVal=pic;return true;
      }
      case 604:{
        IPicture* pic=nullptr;IStream* stream=nullptr;Bytes b;
        if(dispatch()&&SUCCEEDED(dispatch()->QueryInterface(IID_IPicture,(void**)&pic))){
          if(SUCCEEDED(CreateStreamOnHGlobal(nullptr,TRUE,&stream))){
            LONG size=0;HGLOBAL mem=nullptr;
            if(SUCCEEDED(pic->SaveAsFile(stream,TRUE,&size))&&size>0&&SUCCEEDED(GetHGlobalFromStream(stream,&mem))){
              auto p=(unsigned char*)GlobalLock(mem);
              if(p){b.assign(p,p+size);GlobalUnlock(mem);}
            }
            stream->Release();
          }
          pic->Release();
        }
        return b;
      }
      case 606:return error.c_str();
      case 610:return type();
      case 611:return length();
      case 612:case 613:case 614:case 615:case 616:case 617:case 628:return at(arg(0).integer());
      case 618:return set(arg(0),arg(1).integer());
      case 619:return array(arg(0).integer(),arg(1).integer());
      case 627:{
        int kind=arg(0).integer();if(kind>6)return array(kind-6,0);
        clear();if(kind<0)return false;v.vt=vt(kind);return true;
      }
      default:
        if(op>=588&&op<=601){
          auto r=invoke(arg(0).text(),op==594?DISPATCH_PROPERTYPUT:op<594?DISPATCH_PROPERTYGET:DISPATCH_METHOD,args);
          if(op==594)return error.empty();
          return r;
        }
        return {};
    }
  }
};

struct Database {
  struct State {
    Value connection;
    std::map<int,Value> records;
    int next=1;
  };
  std::shared_ptr<State> state=std::make_shared<State>();
  static std::wstring escape(const std::wstring& input){
    std::wstring s=L"{";
    for(auto ch:input){s+=ch;if(ch==L'}')s+=ch;}
    return s+L"}";
  }
  Value call(int op,const std::vector<Value>& args){
    auto arg=[&](size_t i){return i<args.size()?args[i]:Value{};};
    constexpr auto get=DISPATCH_PROPERTYGET, put=DISPATCH_PROPERTYPUT, run=DISPATCH_METHOD;
    auto& c=state->connection;
    auto& sets=state->records;
    if(op==540||op==539||op==573||op==574){
      sets.clear();
      if(c.dispatch())c.invoke(L"Close",run,{});
      c.clear();
      if(op==540)return {};
      std::wstring s=arg(0).text();
      if(s.empty())return false;
      if(op==573){
        // The Jet ODBC driver treats braces around DBQ as literal file name characters.
        auto uid=arg(1).text(), pwd=arg(2).text();
        auto field=[](const std::wstring& v){
          return v.find_first_of(L";\r\n") == std::wstring::npos &&
            v.find(L'\0') == std::wstring::npos && (v.empty() || v.front()!=L'{');
        };
        if(!field(s)||!field(uid)||!field(pwd))return false;
        s=L"Driver={Microsoft Access Driver (*.mdb)};DBQ="+s+L";UID="+uid+L";PWD="+pwd;
      }else if(op==574){
        s=L"Driver={SQL Server};Server="+escape(s)+L";Database="+escape(arg(3).text());
        s+=L";UID="+escape(arg(1).text())+L";PWD="+escape(arg(2).text());
      }
      if(!c.create(L"ADODB.Connection",false))return false;
      if(arg(op==539?1:op==573?3:4).truth())c.invoke(L"Mode",put,{{},1});
      if(!c.error.empty()){c.clear();return false;}
      c.invoke(L"Open",run,{{},s.c_str()});
      if(!c.error.empty()){c.clear();return false;}
      return true;
    }
    if(!c.dispatch())return {};
    if(op==541)return c.invoke(L"ConnectionString",get,{});
    if(op>=542&&op<=544){
      c.invoke(op==542?L"BeginTrans":op==543?L"RollbackTrans":L"CommitTrans",run,{});
      return c.error.empty();
    }
    if(op==555){
      Value cmd;
      if(!cmd.create(L"ADODB.Command",false))return false;
      cmd.invoke(L"ActiveConnection",DISPATCH_PROPERTYPUTREF,{{},c});
      if(!cmd.error.empty())return false;
      cmd.invoke(L"CommandText",put,{{},arg(0)});
      if(!cmd.error.empty())return false;
      auto params=cmd.invoke(L"Parameters",get,{});
      for(size_t i=1;i<args.size();++i){
        auto v=args[i];bool bin=v.v.vt==(VT_ARRAY|VT_UI1);
        if(!bin&&v.v.vt!=VT_BSTR)return false;
        int length=bin?v.length():int(v.text().size());
        auto p=cmd.invoke(L"CreateParameter",run,{{},L"",bin?205:203,1,length?length:1,v});
        if(!p.dispatch()||!params.dispatch())return false;
        params.invoke(L"Append",run,{{},p});
        if(!params.error.empty())return false;
      }
      cmd.invoke(L"Execute",run,{});
      return cmd.error.empty();
    }
    if(op==545){
      Value rs;
      if(!rs.create(L"ADODB.Recordset",false))return 0;
      rs.invoke(L"CursorLocation",put,{{},3});
      rs.invoke(L"Open",run,{{},arg(0),c,3,1});
      if(!rs.error.empty())return 0;
      int id=state->next++;sets.emplace(id,rs);return id;
    }
    auto it=sets.find(arg(0).integer());
    if(it==sets.end())return {};
    auto& rs=it->second;
    if(op==554){
      auto key=arg(1);
      if(key.v.vt!=VT_BSTR)key=key.integer()-1;
      auto fields=rs.invoke(L"Fields",get,{});
      auto field=fields.invoke(L"Item",get,{{},key});
      return field.invoke(L"Value",get,{});
    }
    if(op==548||op==549)return rs.invoke(op==548?L"BOF":L"EOF",get,{});
    if(op>=546&&op<=553){
      static const wchar_t* names[]={L"Requery",L"Close",nullptr,nullptr,L"MoveFirst",L"MoveLast",L"MovePrevious",L"MoveNext"};
      rs.invoke(names[op-546],run,{});
      bool ok=rs.error.empty();
      if(op==547)sets.erase(it);
      return ok;
    }
    return {};
  }
};
}
#include "yc_printer.hpp"
#include "yc_grid.hpp"
#include "yc_table.hpp"
#include "yc_io.hpp"
#include "yc_component_events.hpp"
