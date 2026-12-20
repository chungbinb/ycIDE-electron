namespace ycvideo {
struct ComInit {
    HRESULT status=CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED);
    ~ComInit() { if(SUCCEEDED(status)) CoUninitialize(); }
};
template<class T> struct Ptr {
    T* p=nullptr;
    ~Ptr(){ if(p) p->Release(); }
    T* operator->() const { return p; }
};
// WIC 原生 PNG 与 BMP 互转。避免把不可信的位图长度直接传给 GDI。
Bytes convert(const Bytes& data,bool compress) {
    if(data.size()<8 || data.size()>256u*1024*1024) return {};
    if(compress ? (data[0]!='B'||data[1]!='M') : memcmp(data.data(),"\x89PNG\r\n\x1a\n",8)!=0) return {};
    ComInit com;
    Ptr<IWICImagingFactory> factory;
    Ptr<IWICStream> input;
    Ptr<IWICBitmapDecoder> decoder;
    Ptr<IWICBitmapFrameDecode> source;
    Ptr<IStream> output;
    Ptr<IWICBitmapEncoder> encoder;
    Ptr<IWICBitmapFrameEncode> frame;
    UINT w=0,h=0;
    WICPixelFormatGUID format=GUID_WICPixelFormat24bppBGR;
    if(FAILED(CoCreateInstance(CLSID_WICImagingFactory,nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&factory.p))) ||
       FAILED(factory->CreateStream(&input.p)) ||
       FAILED(input->InitializeFromMemory(const_cast<BYTE*>(data.data()),DWORD(data.size()))) ||
       FAILED(factory->CreateDecoderFromStream(input.p,nullptr,WICDecodeMetadataCacheOnDemand,&decoder.p)) ||
       FAILED(decoder->GetFrame(0,&source.p)) || FAILED(source->GetSize(&w,&h)) ||
       !w || !h || w>32768 || h>32768 || uint64_t(w)*h>64000000 ||
       FAILED(CreateStreamOnHGlobal(nullptr,TRUE,&output.p)) ||
       FAILED(factory->CreateEncoder(compress?GUID_ContainerFormatPng:GUID_ContainerFormatBmp,nullptr,&encoder.p)) ||
       FAILED(encoder->Initialize(output.p,WICBitmapEncoderNoCache)) ||
       FAILED(encoder->CreateNewFrame(&frame.p,nullptr)) || FAILED(frame->Initialize(nullptr)) ||
       FAILED(frame->SetSize(w,h)) || FAILED(frame->SetPixelFormat(&format)) ||
       FAILED(frame->WriteSource(source.p,nullptr)) || FAILED(frame->Commit()) || FAILED(encoder->Commit())) return {};
    STATSTG stat{};
    LARGE_INTEGER start{};
    if(FAILED(output->Stat(&stat,STATFLAG_NONAME)) || stat.cbSize.QuadPart>268435456 ||
       FAILED(output->Seek(start,STREAM_SEEK_SET,nullptr))) return {};
    Bytes result(stat.cbSize.LowPart);
    ULONG got=0;
    if(FAILED(output->Read(result.data(),DWORD(result.size()),&got)) || got!=result.size()) return {};
    return result;
}
static bool bitmap(const Bytes& bytes,int& w,int& h) {
    if(bytes.size()<54 || bytes[0]!='B' || bytes[1]!='M') return false;
    BITMAPINFOHEADER info;
    DWORD offset;
    memcpy(&info,bytes.data()+14,40); memcpy(&offset,bytes.data()+10,4);
    if(info.biSize!=40 || offset!=54 || info.biPlanes!=1 || info.biCompression!=BI_RGB ||
       (info.biBitCount!=24 && info.biBitCount!=32) || info.biWidth<1 || info.biWidth>32768 ||
       !info.biHeight || info.biHeight>32768 || info.biHeight< -32768) return false;
    w=info.biWidth; h=std::abs(info.biHeight);
    return offset+size_t((w*info.biBitCount+31)/32)*4*h<=bytes.size();
}
bool Video::display(const Bytes& data) {
    int w,h;
    if(!bitmap(data,w,h)) return false;
    BITMAPINFO info{};
    memcpy(&info.bmiHeader,data.data()+14,40);
    HDC dc=GetDC(nullptr);
    HBITMAP bmp=CreateDIBitmap(dc,&info.bmiHeader,CBM_INIT,data.data()+54,&info,DIB_RGB_COLORS);
    ReleaseDC(nullptr,dc);
    if(!bmp) return false;
    if(!state) state=std::make_shared<State>();
    if(!IsWindow(state->display))
        state->display=CreateWindowW(L"STATIC",L"视频帧",WS_OVERLAPPEDWINDOW|SS_BITMAP|WS_VISIBLE,
            100,100,w,h,nullptr,nullptr,GetModuleHandleW(nullptr),nullptr);
    if(!state->display) { DeleteObject(bmp); return false; }
    SendMessageW(state->display,STM_SETIMAGE,IMAGE_BITMAP,(LPARAM)bmp);
    if(state->image) DeleteObject(state->image);
    state->image=bmp;
    return true;
}
static LRESULT CALLBACK frameReady(HWND w,LPVIDEOHDR hdr) {
    auto callback=reinterpret_cast<FrameEvent>(GetPropW(w,L"ycFrameEvent"));
    if(!callback || !hdr || !hdr->lpData || hdr->dwBytesUsed>hdr->dwBufferLength || hdr->dwBytesUsed>268435456) return TRUE;
    BITMAPINFOHEADER info{};
    if(capGetVideoFormat(w,&info,sizeof(info))!=sizeof(info) || info.biCompression!=BI_RGB) return TRUE;
    Bytes b(54+hdr->dwBytesUsed);
    BITMAPFILEHEADER head{0x4d42,DWORD(b.size()),0,0,54};
    memcpy(b.data(),&head,14); memcpy(b.data()+14,&info,40);
    memcpy(b.data()+54,hdr->lpData,hdr->dwBytesUsed);
    int width,height;
    if(bitmap(b,width,height)) callback(b);
    return TRUE;
}
bool Video::record(bool defaults,const wchar_t* path,int ms,bool prompt,bool left,bool right,int seconds,FrameEvent event) {
    if((!defaults && (ms<1 || ms>4294967 || seconds< -1)) || !open()) return false;
    auto hold=state;
    HWND w=hold->window;
    CAPTUREPARMS p{};
    if(!capCaptureGetSetup(w,&p,sizeof(p))) return false;
    if(!defaults) {
        p.dwRequestMicroSecPerFrame=ms*1000u;
        p.fMakeUserHitOKToCapture=prompt;
        p.fAbortLeftMouse=left; p.fAbortRightMouse=right;
        p.fLimitEnabled=seconds>=0;
        if(seconds>=0) p.wTimeLimit=seconds;
    }
    p.fCaptureAudio=FALSE;
    if(!capCaptureSetSetup(w,&p,sizeof(p))) return false;
    if(path && *path && !SendMessageW(w,WM_CAP_FILE_SET_CAPTURE_FILEW,0,(LPARAM)path)) return false;
    if(event) SetPropW(w,L"ycFrameEvent",reinterpret_cast<HANDLE>(event));
    else RemovePropW(w,L"ycFrameEvent");
    capSetCallbackOnVideoStream(w,event ? frameReady : nullptr);
    return path && *path ? capCaptureSequence(w) : capCaptureSequenceNoFile(w);
}
}
