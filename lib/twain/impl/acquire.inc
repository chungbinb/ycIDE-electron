namespace ycvideo {
Scanner& scanner(const wchar_t* name) {
    static thread_local std::map<std::wstring,Scanner> instances;
    return instances[name?name:L""];
}
// 使用 WIA Automation，以 DeviceID 跨调用保存选择，不跨线程持有 COM 接口。
struct Value : VARIANT {
    Value(){ VariantInit(this); }
    explicit Value(long n):Value(){ vt=VT_I4; lVal=n; }
    explicit Value(const wchar_t* s):Value(){ vt=VT_BSTR; bstrVal=SysAllocString(s); }
    explicit Value(IDispatch* p):Value(){ vt=VT_DISPATCH; pdispVal=p; if(p) p->AddRef(); }
    Value(const Value& v):Value(){ VariantCopy(this,const_cast<Value*>(&v)); }
    Value& operator=(const Value& v) { VariantCopy(this,const_cast<Value*>(&v)); return *this; }
    ~Value(){ VariantClear(this); }
    bool valid() const { return vt==VT_DISPATCH && pdispVal; }
    static Value create(const wchar_t* name) {
        CLSID id;
        Value v;
        if(SUCCEEDED(CLSIDFromProgID(name,&id)) &&
           SUCCEEDED(CoCreateInstance(id,nullptr,CLSCTX_INPROC_SERVER,IID_IDispatch,(void**)&v.pdispVal))) v.vt=VT_DISPATCH;
        return v;
    }
    Value get(const wchar_t* property,std::initializer_list<Value> args={}) const {
        Value result;
        if(!valid()) return result;
        DISPID id;
        LPOLESTR key=const_cast<wchar_t*>(property);
        if(FAILED(pdispVal->GetIDsOfNames(IID_NULL,&key,1,LOCALE_USER_DEFAULT,&id))) return result;
        std::vector<VARIANT> reversed(args.begin(),args.end());
        std::reverse(reversed.begin(),reversed.end());
        DISPPARAMS p{reversed.data(),nullptr,UINT(reversed.size()),0};
        if(FAILED(pdispVal->Invoke(id,IID_NULL,LOCALE_USER_DEFAULT,DISPATCH_METHOD|DISPATCH_PROPERTYGET,
            &p,&result,nullptr,nullptr))) return {};
        return result;
    }
    std::wstring text() const { return vt==VT_BSTR && bstrVal?bstrVal:L""; }
};
static Value devices() { return Value::create(L"WIA.DeviceManager").get(L"DeviceInfos"); }
bool Scanner::init() {
    ComInit com;
    return devices().valid();
}
int Scanner::select(bool first,int index) {
    ComInit com;
    auto list=devices();
    if(!list.valid()) return -1;
    Value device;
    if(first || index>0) device=list.get(L"Item",{Value(first?1L:long(index))});
    else if(index==-1) {
        auto dialog=Value::create(L"WIA.CommonDialog");
        if(!dialog.valid()) return -1;
        device=dialog.get(L"ShowSelectDevice",{Value(0L),Value(1L),Value(0L)});
        if(!device.valid()) return 2;
    }
    auto key=device.get(L"DeviceID").text();
    if(key.empty()) return -1;
    id=key;
    picture.clear();
    return 1;
}
bool Scanner::acquire(bool ui,PictureEvent event) {
    ComInit com;
    auto list=devices();
    auto count=list.get(L"Count");
    if(id.empty() || count.vt!=VT_I4) return false;
    for(long i=1;i<=count.lVal;i++) {
        auto info=list.get(L"Item",{Value(i)});
        if(info.get(L"DeviceID").text()!=id) continue;
        auto device=info.get(L"Connect");
        auto dialog=Value::create(L"WIA.CommonDialog");
        auto items=ui?dialog.get(L"ShowSelectItems",{device}):device.get(L"Items");
        auto item=items.get(L"Item",{Value(1L)});
        Value format(L"{B96B3CAB-0728-11D3-9D7B-0000F81EF32E}");
        auto image=ui?dialog.get(L"ShowTransfer",{item,format}):item.get(L"Transfer",{format});
        auto data=image.get(L"FileData").get(L"BinaryData");
        if(data.vt!=(VT_ARRAY|VT_UI1) || !data.parray || data.parray->cDims!=1) return false;
        ULONG n=data.parray->rgsabound[0].cElements;
        BYTE* raw=nullptr;
        if(!n || n>268435456 || FAILED(SafeArrayAccessData(data.parray,(void**)&raw))) return false;
        Bytes temp(raw,raw+n);
        SafeArrayUnaccessData(data.parray);
        int w,h;
        if(!bitmap(temp,w,h)) return false;
        picture=std::move(temp);
        if(event) event(picture,w,h);
        return true;
    }
    return false;
}
bool Scanner::save(const wchar_t* path) const {
    if(!path || !*path || picture.empty()) return false;
    FILE* f=_wfopen(path,L"wb");
    if(!f) return false;
    bool ok=fwrite(picture.data(),1,picture.size(),f)==picture.size();
    return fclose(f)==0 && ok;
}
}
