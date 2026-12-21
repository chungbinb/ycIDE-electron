#pragma once
#include <windows.h>
#include <d3d9.h>
#include <d3dx9.h>
#include <algorithm>
#include <vector>
#include <string>
#include <type_traits>
#include <cmath>
namespace yc3 {
using Bytes=std::vector<unsigned char>;
using Array=std::vector<long long>;
using Text=std::wstring;
template<class T>class Ref{
    T* p=nullptr;
public:
    Ref()=default;
    Ref(const Ref& v):p(v.p){if(p)p->AddRef();}
    Ref& operator=(const Ref& v){if(v.p)v.p->AddRef();if(p)p->Release();p=v.p;return *this;}
    ~Ref(){if(p)p->Release();}
    T* get()const{return p;}
    T** put(){if(p)p->Release();p=nullptr;return &p;}
};
using RIDirect3DSurface9=Ref<IDirect3DSurface9>;
using RIDirect3DDevice9=Ref<IDirect3DDevice9>;
using RIDirect3DResource9=Ref<IDirect3DResource9>;
using RIDirect3DTexture9=Ref<IDirect3DTexture9>;
using RIDirect3DBaseTexture9=Ref<IDirect3DBaseTexture9>;
using RIDirect3DVolumeTexture9=Ref<IDirect3DVolumeTexture9>;
using RIDirect3DCubeTexture9=Ref<IDirect3DCubeTexture9>;
using RIDirect3DVertexBuffer9=Ref<IDirect3DVertexBuffer9>;
using RIDirect3DVertexShader9=Ref<IDirect3DVertexShader9>;
using RIDirect3DVertexDeclaration9=Ref<IDirect3DVertexDeclaration9>;
using RIDirect3DIndexBuffer9=Ref<IDirect3DIndexBuffer9>;
using RID3DXMesh=Ref<ID3DXMesh>;
using RIDirect3DStateBlock9=Ref<IDirect3DStateBlock9>;
using RIDirect3DSwapChain9=Ref<IDirect3DSwapChain9>;
using RIDirect3DVolume9=Ref<IDirect3DVolume9>;
using RIDirect3DPixelShader9=Ref<IDirect3DPixelShader9>;
using Device=Ref<IDirect3DDevice9>;using Model=Ref<ID3DXMesh>;using Index=Ref<IDirect3DIndexBuffer9>;
using Surface=Ref<IDirect3DSurface9>;
struct Rect{int 左边=0,顶边=0,右边=0,底边=0;};
struct V3{float X=0,Y=0,Z=0;};
struct V4{float X=0,Y=0,Z=0,W=0;};
struct Matrix{float _11=0,_12=0,_13=0,_14=0,_21=0,_22=0,_23=0,_24=0,_31=0,_32=0,_33=0,_34=0,_41=0,_42=0,_43=0,_44=0;};
struct Plane{float a=0,b=0,c=0,d=0;};
inline float dot(Plane p,V3 v,bool pos){return p.a*v.X+p.b*v.Y+p.c*v.Z+(pos?p.d:0);}
struct View{DWORD 顶点横坐标=0,顶点纵坐标=0,宽度=0,高度=0;float 最小变换值=0,最大变换值=1;};
struct Color{float 红色=0,绿色=0,蓝色=0,透明=1;};
struct Material{Color 漫射光颜色,环境光颜色,镜面光颜色,自发光颜色;float 强度=0;};
struct Light{int 灯光类型=0;Color 漫射光颜色,镜面光颜色,环境光颜色;V3 位置,方向;float 距离=0,衰减因子=0,衰减值0=0,衰减值1=0,衰减值2=0,内径=0,外径=0;};
struct Guid{DWORD 数据1=0;WORD 数据2=0,数据3=0;long long 数据4=0;};
struct VertexDesc{int 像素格式=0,资源类型=0,使用=0,内存池=0,大小=0,灵活顶点=0;};
struct IndexDesc{int 像素格式=0,资源类型=0,使用=0,内存池=0,大小=0;};
struct Element{WORD 序号=0,偏移=0;BYTE 类型=0,方法=0,用途=0,用途索引=0;};
struct Params{
    int 后台缓冲页面宽度=0,后台缓冲页面高度=0,后台缓冲页面像素格式=0,后台缓冲页面数量=1,多重采样类型=0,多重采样质量等级=0,交换效果=1;
    long long 设备窗口句柄=0;
    int 窗口模式=1,自动创建深度缓冲=0,深度缓冲的格式=0,附加特性=0,屏幕刷新率=0,交换间隔=0;
};
struct SurfaceDesc{int 格式=0,资源类型=0,用途=0,内存分配类型=0,多重采样类型=0,多重采样质量等级=0,宽度=0,高度=0;};
struct Locked{int 页面行距=0;long long 锁定的数据=0;};
struct Palette{BYTE 红色值=0,绿色值=0,兰色值=0,透明值=0;PALETTEENTRY rest[255]{};};
struct Mode{int 宽度=0,高度=0,刷新率=0,页面格式=0;};
struct Box{int 左=0,顶=0,右=0,底=0,前=0,后=0;};
struct VolumeDesc{int 空间像素格式=0,资源类型=0,使用=0,内存池=0,宽=0,高=0,深=0;};
struct Caps{DWORD 设备类型,适配器序号,驱动特性,驱动特性2,交换间隔,设备特性,混杂驱动图元特性,光栅绘制特性,源混合特性,目标混合特性,阿尔法测试比较特性,混杂纹理映射特性,纹理对象的寻址特性,最大纹理宽度,最大纹理高度,体积纹理三维的最大值,模板缓冲特性,纹理操作特性,最大纹理混合层数量,顶点处理特性,最大顶点混合矩阵个数,最大顶点混合矩阵索引,最大图元数,顶点着色器版本,像素着色器版本,设备适配镶嵌特性;};
struct Image{int 源图宽=0,源图高=0,源图深=0,源图渐进级数=0,格式=0,纹理类型=0,图像格式=0;};
struct Range{DWORD 标识符,开始面,面数量,开始顶点,顶点数量;};
struct Hit{DWORD 三角形索引;float 重心坐标U分量,重心坐标V分量,距离;};
template<class T>inline T* out(T& v){return &v;}
inline std::nullptr_t out(std::nullptr_t){return nullptr;}
#define YC_DX_MAP(A,B) static_assert(sizeof(A)==sizeof(B));inline B* ptr(const A& t){return (B*)&t;}
YC_DX_MAP(V3,D3DXVECTOR3) YC_DX_MAP(V4,D3DXVECTOR4) YC_DX_MAP(Matrix,D3DXMATRIX)
YC_DX_MAP(Plane,D3DXPLANE) YC_DX_MAP(View,D3DVIEWPORT9) YC_DX_MAP(Light,D3DLIGHT9)
YC_DX_MAP(Material,D3DMATERIAL9) YC_DX_MAP(Guid,GUID) YC_DX_MAP(VertexDesc,D3DVERTEXBUFFER_DESC)
YC_DX_MAP(IndexDesc,D3DINDEXBUFFER_DESC) YC_DX_MAP(Element,D3DVERTEXELEMENT9) YC_DX_MAP(Params,D3DPRESENT_PARAMETERS)
YC_DX_MAP(SurfaceDesc,D3DSURFACE_DESC) YC_DX_MAP(Locked,D3DLOCKED_RECT) YC_DX_MAP(Mode,D3DDISPLAYMODE)
YC_DX_MAP(Box,D3DBOX) YC_DX_MAP(VolumeDesc,D3DVOLUME_DESC) YC_DX_MAP(Image,D3DXIMAGE_INFO)
YC_DX_MAP(Hit,D3DXINTERSECTINFO) YC_DX_MAP(Range,D3DXATTRIBUTERANGE)
#undef YC_DX_MAP
inline RECT* ptr(const Rect& r){return r.右边>r.左边&&r.底边>r.顶边?(RECT*)&r:nullptr;}
inline PALETTEENTRY* paletteData(const Palette& p){return (PALETTEENTRY*)&p;}
inline int bits(float f){int n;memcpy(&n,&f,4);return n;}
template<class T>bool freeData(Ref<T>& obj,Guid g){return obj.get()&&SUCCEEDED(obj.get()->FreePrivateData(*ptr(g)));}
template<class T>bool setData(Ref<T>& obj,Guid g,const Bytes& b,int flags){
    return obj.get()&&!flags&&SUCCEEDED(obj.get()->SetPrivateData(*ptr(g),b.data(),b.size(),0));
}
template<class T>bool getData(Ref<T>& obj,Guid g,Bytes& b){
    DWORD n=0;if(!obj.get())return false;obj.get()->GetPrivateData(*ptr(g),nullptr,&n);
    if(!n||n>64000000)return false;b.resize(n);return SUCCEEDED(obj.get()->GetPrivateData(*ptr(g),b.data(),&n));
}
inline int levels(Ref<IDirect3DResource9>& r){
    Ref<IDirect3DBaseTexture9> t;return r.get()&&SUCCEEDED(r.get()->QueryInterface(IID_IDirect3DBaseTexture9,(void**)t.put()))?t.get()->GetLevelCount():0;
}
template<class T>bool texture(Device& d,int i,Ref<T>& r){return d.get()&&SUCCEEDED(d.get()->SetTexture(i,r.get()));}
inline bool texture(Device& d,int i,int v){return !v&&d.get()&&SUCCEEDED(d.get()->SetTexture(i,nullptr));}
inline long long dc(Surface& s){HDC h=nullptr;if(s.get())s.get()->GetDC(&h);return (long long)h;}
inline Locked lock(Surface& s,int k,Rect r){Locked l;if(s.get())s.get()->LockRect(ptr(l),ptr(r),k);return l;}
inline bool check(Surface& s,int k,Rect r){return lock(s,k,r).锁定的数据&&SUCCEEDED(s.get()->UnlockRect());}
inline bool create(Device& d,Params& p,long long w,int type,int behavior){
    Ref<IDirect3D9> root;*root.put()=Direct3DCreate9(D3D_SDK_VERSION);
    if(!root.get())return false;if(!p.设备窗口句柄)p.设备窗口句柄=w;
    return SUCCEEDED(root.get()->CreateDevice(0,(D3DDEVTYPE)(type?type:1),(HWND)w,behavior?behavior:D3DCREATE_SOFTWARE_VERTEXPROCESSING,ptr(p),d.put()));
}
inline bool clear(Device& d,int flags,int color,float z,int stencil,Rect r){
    auto a=ptr(r);return d.get()&&SUCCEEDED(d.get()->Clear(a?1:0,(D3DRECT*)a,flags,color,z,stencil));
}
inline bool clip(Device& d,int i,float value){float a[]={value,0,0,0};return d.get()&&SUCCEEDED(d.get()->SetClipPlane(i,a));}
inline float getClip(Device& d,int i){float f[4]{};if(d.get())d.get()->GetClipPlane(i,f);return f[0];}
inline bool palette(Device& d,int i,const Palette& p){return d.get()&&SUCCEEDED(d.get()->SetPaletteEntries(i,paletteData(p)));}
inline int state(Device& d,int k,int i){
    if(!d.get())return 0;DWORD n=0;
    if(k==0)d.get()->GetFVF(&n);if(k==1)d.get()->GetLightEnable(i,(BOOL*)&n);
    if(k==2)d.get()->GetRenderState((D3DRENDERSTATETYPE)i,&n);if(k==3)d.get()->ValidateDevice(&n);return int(n);
}
inline bool caps(Device& d,Caps& a){
    D3DCAPS9 c{};if(!d.get()||FAILED(d.get()->GetDeviceCaps(&c)))return false;
    a={DWORD(c.DeviceType),c.AdapterOrdinal,c.Caps,c.Caps2,c.PresentationIntervals,c.DevCaps,c.PrimitiveMiscCaps,c.RasterCaps,c.SrcBlendCaps,c.DestBlendCaps,c.AlphaCmpCaps,c.TextureCaps,c.TextureAddressCaps,c.MaxTextureWidth,c.MaxTextureHeight,c.MaxVolumeExtent,c.StencilCaps,c.TextureOpCaps,c.MaxTextureBlendStages,c.VertexProcessingCaps,c.MaxVertexBlendMatrices,c.MaxVertexBlendMatrixIndex,c.MaxPrimitiveCount,c.VertexShaderVersion,c.PixelShaderVersion,c.DevCaps2};return true;
}
inline bool update(Device& d,Surface& s,Rect r,Surface& dest,int x,int y){
    POINT pt{x,y};return d.get()&&s.get()&&dest.get()&&SUCCEEDED(d.get()->UpdateSurface(s.get(),ptr(r),dest.get(),&pt));
}
inline bool declaration(Device& d,Element e,Ref<IDirect3DVertexDeclaration9>& out){
    D3DVERTEXELEMENT9 els[]={*ptr(e),D3DDECL_END()};return d.get()&&SUCCEEDED(d.get()->CreateVertexDeclaration(els,out.put()));
}
template<class T>bool shader(Device& d,const wchar_t* src,Ref<T>& out){
    if(!d.get()||!src)return false;
    Ref<ID3DXBuffer> code;int n=WideCharToMultiByte(CP_UTF8,0,src,-1,nullptr,0,nullptr,nullptr);
    std::string s(n,0);WideCharToMultiByte(CP_UTF8,0,src,-1,s.data(),n,nullptr,nullptr);
    if(FAILED(D3DXAssembleShader(s.c_str(),n-1,nullptr,nullptr,0,code.put(),nullptr)))return false;
    auto p=(DWORD*)code.get()->GetBufferPointer();
    if constexpr(std::is_same_v<T,IDirect3DVertexShader9>)return SUCCEEDED(d.get()->CreateVertexShader(p,out.put()));
    else return SUCCEEDED(d.get()->CreatePixelShader(p,out.put()));
}
inline bool constants(Device& d,bool vertex,int start,const float* a,int n){
    if(!d.get()||n<1)return false;
    return SUCCEEDED(vertex?d.get()->SetVertexShaderConstantF(start,a,n):d.get()->SetPixelShaderConstantF(start,a,n));
}
inline bool constants(Device& d,bool vertex,int start,const Matrix& m,int n){return n<=4&&constants(d,vertex,start,&m._11,n);}
inline bool constants(Device& d,bool vertex,int start,const Array& a,int n){
    if(n<1||size_t(n)>a.size()/4)return false;std::vector<float> values;
    for(auto x:a){double f;memcpy(&f,&x,8);values.push_back(float(f));}return constants(d,vertex,start,values.data(),n);
}
int adapters();std::vector<Mode> modes(int,int);bool display(int,Mode&);bool checkType(int,int,int,int,bool);bool checkFormat(int,int,int,int,int,int);
template<class T>bool data(Ref<T>& ref,bool write,int offset,int size,Bytes& b){
    auto o=ref.get();if(!o||offset<0||size<0)return false;
    std::conditional_t<std::is_same_v<T,IDirect3DIndexBuffer9>,D3DINDEXBUFFER_DESC,D3DVERTEXBUFFER_DESC> desc{};
    if(FAILED(o->GetDesc(&desc))||offset>=desc.Size)return false;
    size_t n=size?size:write?b.size():desc.Size-offset;if(!n||n>desc.Size-offset||write&&n>b.size())return false;
    if(!write)b.resize(n);void* mem;
    if(FAILED(o->Lock(offset,n,&mem,write?0:D3DLOCK_READONLY)))return false;
    if(write)memcpy(mem,b.data(),n);else memcpy(b.data(),mem,n);return SUCCEEDED(o->Unlock());
}
template<class T>bool data(Ref<T>& r,bool write,int offset,Bytes& b){return data(r,write,offset,0,b);}
inline bool transfer(bool write,Bytes& bytes,void* memory,int pitch,int rows,int slice=0,int depth=1){
    if(!memory||pitch<=0||rows<=0||depth<=0||slice<0||1LL*pitch*rows>268435456/depth)return false;
    size_t n=size_t(pitch)*rows*depth;
    if(write&&bytes.size()<n)return false;if(!write)bytes.resize(n);
    for(int i=0;i<depth;i++)for(int y=0;y<rows;y++){
        auto dst=(BYTE*)memory+i*slice+y*pitch,src=bytes.data()+(i*rows+y)*pitch;
        if(write)memcpy(dst,src,pitch);else memcpy(src,dst,pitch);
    }return true;
}
inline bool valid(D3DFORMAT f){return f!=D3DFMT_DXT1&&f!=D3DFMT_DXT2&&f!=D3DFMT_DXT3&&f!=D3DFMT_DXT4&&f!=D3DFMT_DXT5;}
inline bool data(Ref<IDirect3DTexture9>& ref,bool write,int level,Rect r,Bytes& b){
    auto t=ref.get();D3DSURFACE_DESC d;D3DLOCKED_RECT l;
    if(!t||FAILED(t->GetLevelDesc(level,&d))||!valid(d.Format)||r.左边||FAILED(t->LockRect(level,&l,ptr(r),0)))return false;
    bool ok=transfer(write,b,l.pBits,l.Pitch,ptr(r)?r.底边-r.顶边:d.Height);t->UnlockRect(level);return ok;
}
inline bool data(Ref<IDirect3DCubeTexture9>& ref,bool write,int face,int level,Rect r,Bytes& b){
    auto t=ref.get();D3DSURFACE_DESC d;D3DLOCKED_RECT l;auto f=D3DCUBEMAP_FACES(face);
    if(!t||FAILED(t->GetLevelDesc(level,&d))||!valid(d.Format)||r.左边||FAILED(t->LockRect(f,level,&l,ptr(r),0)))return false;
    bool ok=transfer(write,b,l.pBits,l.Pitch,ptr(r)?r.底边-r.顶边:d.Height);t->UnlockRect(f,level);return ok;
}
inline bool data(Ref<IDirect3DVolume9>& ref,bool write,Box b,Bytes& bytes){
    auto v=ref.get();D3DVOLUME_DESC desc;D3DLOCKED_BOX l;
    bool region=b.右>b.左&&b.底>b.顶&&b.后>b.前;
    if(!v||b.左||FAILED(v->GetDesc(&desc))||!valid(desc.Format)||FAILED(v->LockBox(&l,region?ptr(b):nullptr,0)))return false;
    bool ok=transfer(write,bytes,l.pBits,l.RowPitch,region?b.底-b.顶:desc.Height,l.SlicePitch,region?b.后-b.前:desc.Depth);v->UnlockBox();return ok;
}
inline bool data(Ref<IDirect3DVolumeTexture9>& t,bool write,int level,Box b,Bytes& bytes){
    Ref<IDirect3DVolume9> v;return t.get()&&SUCCEEDED(t.get()->GetVolumeLevel(level,v.put()))&&data(v,write,b,bytes);
}
bool meshData(Model&,int,int,Bytes&);
bool elements(Model&,std::vector<Element>&);bool elements(Ref<IDirect3DVertexDeclaration9>&,std::vector<Element>&);
bool clean(Model&,const Array&,Model&,Array&);
bool bounds(const std::vector<V3>&,int,int,V3&,V3&);bool sphere(const std::vector<V3>&,int,int,V3&,float&);
bool normals(Model&,const Array&);bool tangents(Model&,int,int,int,int,const Array&);
bool strip(Model&,int,int,Index&,int&);bool strips(Model&,int,int,Index&,int&,Array&,int&);
bool mesh(int,int,int,const std::vector<Element>&,Device&,Model&);
bool meshFvf(int,int,int,int,Device&,Model&);
bool intersect(Model&,V3,V3,int&,float*,float*,float*,std::vector<Hit>*);
bool loadMesh(const wchar_t*,int,Device&,Array*,std::vector<Material>*,Array*,Model&);
bool saveMesh(const wchar_t*,Model&,const Array&,const std::vector<Material>&,int,int,const Array&);
bool clone(Model&,int,const std::vector<Element>&,Device&,Model&);
bool attributes(Model&,std::vector<Range>&);
}
