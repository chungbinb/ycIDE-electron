#include "../include/yc_ogrelib.hpp"
namespace yc3{
static IDirect3D9* root(){
    static Ref<IDirect3D9> r;if(!r.get())*r.put()=Direct3DCreate9(D3D_SDK_VERSION);return r.get();
}
int adapters(){return root()?root()->GetAdapterCount():0;}
std::vector<Mode> modes(int i,int format){
    std::vector<Mode> a;if(!root())return a;auto f=(D3DFORMAT)format;
    auto n=root()->GetAdapterModeCount(i,f);for(UINT j=0;j<n;j++){Mode m;if(SUCCEEDED(root()->EnumAdapterModes(i,f,j,ptr(m))))a.push_back(m);}return a;
}
bool display(int i,Mode& m){return root()&&SUCCEEDED(root()->GetAdapterDisplayMode(i,ptr(m)));}
bool checkType(int i,int t,int f,int b,bool w){return root()&&SUCCEEDED(root()->CheckDeviceType(i,D3DDEVTYPE(t),D3DFORMAT(f),D3DFORMAT(b),w));}
bool checkFormat(int i,int t,int f,int usage,int resource,int format){
    return root()&&SUCCEEDED(root()->CheckDeviceFormat(i,D3DDEVTYPE(t),D3DFORMAT(f),usage,D3DRESOURCETYPE(resource),D3DFORMAT(format)));
}
bool meshData(Model& m,int k,int len,Bytes& b){
    auto p=m.get();if(!p||len<0)return false;
    int kind=(k-372)/2;bool write=k%2==0;
    size_t size=kind==0?p->GetNumFaces()*4ull:kind==1?p->GetNumVertices()*size_t(p->GetNumBytesPerVertex()):p->GetNumFaces()*(p->GetOptions()&D3DXMESH_32BIT?12ull:6ull);
    size_t n=write?b.size():len?len:size;if(!n||n>size||n>268435456)return false;
    if(!write)b.resize(n);void* mem;int flags=write?0:D3DLOCK_READONLY;
    if(FAILED(kind==0?p->LockAttributeBuffer(flags,(DWORD**)&mem):kind==1?p->LockVertexBuffer(flags,&mem):p->LockIndexBuffer(flags,&mem)))return false;
    if(write)memcpy(mem,b.data(),n);else memcpy(b.data(),mem,n);
    return SUCCEEDED(kind==0?p->UnlockAttributeBuffer():kind==1?p->UnlockVertexBuffer():p->UnlockIndexBuffer());
}
bool elements(Model& m,std::vector<Element>& a){
    if(!m.get())return false;a.resize(MAX_FVF_DECL_SIZE);
    if(FAILED(m.get()->GetDeclaration(ptr(a.front()))))return false;
    for(size_t i=0;i<a.size();i++)if(a[i].序号==255){a.resize(i);break;}return true;
}
bool elements(Ref<IDirect3DVertexDeclaration9>& d,std::vector<Element>& a){
    UINT n=0;if(!d.get()||FAILED(d.get()->GetDeclaration(nullptr,&n))||!n)return false;
    a.resize(n);return SUCCEEDED(d.get()->GetDeclaration(ptr(a.front()),&n));
}
static bool adj(Model& m,const Array& a,std::vector<DWORD>& v){
    if(!m.get()||!a.empty()&&a.size()!=3ull*m.get()->GetNumFaces())return false;v.assign(a.begin(),a.end());return true;
}
bool clean(Model& m,const Array& input,Model& dst,Array& output){
    std::vector<DWORD> a;if(!adj(m,input,a)||a.empty())return false;
    std::vector<DWORD> b(a.size());if(FAILED(D3DXCleanMesh(D3DXCLEAN_SIMPLIFICATION,m.get(),a.data(),dst.put(),b.data(),nullptr)))return false;
    output.assign(b.begin(),b.end());return true;
}
bool bounds(const std::vector<V3>& a,int n,int stride,V3& low,V3& high){
    return n>0&&n<=a.size()&&stride==sizeof(V3)&&SUCCEEDED(D3DXComputeBoundingBox(ptr(a.front()),n,stride,ptr(low),ptr(high)));
}
bool sphere(const std::vector<V3>& a,int n,int stride,V3& c,float& r){
    return n>0&&n<=a.size()&&stride==sizeof(V3)&&SUCCEEDED(D3DXComputeBoundingSphere(ptr(a.front()),n,stride,ptr(c),&r));
}
bool normals(Model& m,const Array& a){std::vector<DWORD> v;return adj(m,a,v)&&SUCCEEDED(D3DXComputeNormals(m.get(),v.data()));}
bool tangents(Model& m,int t,int u,int w,int flags,const Array& a){std::vector<DWORD> v;return adj(m,a,v)&&SUCCEEDED(D3DXComputeTangent(m.get(),t,u,w,flags,v.data()));}
bool strip(Model& m,int i,int opt,Index& out,int& n){return m.get()&&SUCCEEDED(D3DXConvertMeshSubsetToSingleStrip(m.get(),i,opt,out.put(),(DWORD*)&n));}
bool strips(Model& m,int i,int opt,Index& out,int& n,Array& sizes,int& count){
    Ref<ID3DXBuffer> buffer;
    if(!m.get()||FAILED(D3DXConvertMeshSubsetToStrips(m.get(),i,opt,out.put(),(DWORD*)&n,buffer.put(),(DWORD*)&count))||!buffer.get())return false;
    auto p=(DWORD*)buffer.get()->GetBufferPointer();sizes.assign(p,p+count);return true;
}
static std::vector<D3DVERTEXELEMENT9> declaration(const std::vector<Element>& e){
    std::vector<D3DVERTEXELEMENT9> v;for(auto& i:e)if(i.序号!=255)v.push_back(*ptr(i));v.push_back(D3DDECL_END());return v;
}
bool mesh(int f,int v,int opt,const std::vector<Element>& e,Device& d,Model& m){
    return d.get()&&!e.empty()&&SUCCEEDED(D3DXCreateMesh(f,v,opt,declaration(e).data(),d.get(),m.put()));
}
bool meshFvf(int f,int v,int opt,int format,Device& d,Model& m){
    return d.get()&&SUCCEEDED(D3DXCreateMeshFVF(f,v,opt,format,d.get(),m.put()));
}
bool intersect(Model& m,V3 a,V3 b,int& idx,float* u,float* v,float* dist,std::vector<Hit>* hits){
    BOOL hit=0;DWORD n=0;Ref<ID3DXBuffer> buffer;float x,y,z;
    if(!m.get()||FAILED(D3DXIntersect(m.get(),ptr(a),ptr(b),&hit,(DWORD*)&idx,u?u:&x,v?v:&y,dist?dist:&z,buffer.put(),&n)))return false;
    if(hits){hits->clear();if(buffer.get()){auto p=(Hit*)buffer.get()->GetBufferPointer();hits->assign(p,p+n);}}return hit;
}
bool loadMesh(const wchar_t* file,int opt,Device& d,Array* adjacency,std::vector<Material>* materials,Array* texts,Model& m){
    DWORD count=0;Ref<ID3DXBuffer> adj,mat;
    if(!d.get()||FAILED(D3DXLoadMeshFromXW(file,opt,d.get(),adj.put(),mat.put(),nullptr,&count,m.put())))return false;
    if(adjacency&&adj.get()){auto a=(DWORD*)adj.get()->GetBufferPointer();adjacency->assign(a,a+adj.get()->GetBufferSize()/4);}
    if(materials)materials->clear();if(texts)texts->clear();
    if(mat.get())for(UINT i=0;i<count;i++){
        auto& a=((D3DXMATERIAL*)mat.get()->GetBufferPointer())[i];
        if(materials){Material v;memcpy(&v,&a.MatD3D,sizeof v);materials->push_back(v);}
        if(texts){auto s=a.pTextureFilename?a.pTextureFilename:"";int len=MultiByteToWideChar(CP_ACP,0,s,-1,nullptr,0);
            std::wstring value(len,0);MultiByteToWideChar(CP_ACP,0,s,-1,value.data(),len);texts->push_back((long long)_wcsdup(value.c_str()));}
    }return true;
}
bool saveMesh(const wchar_t* file,Model& m,const Array& a,const std::vector<Material>& mats,int n,int format,const Array& files){
    std::vector<DWORD> v;if(!adj(m,a,v)||n<0||n>mats.size())return false;
    std::vector<D3DXMATERIAL> mat(n);std::vector<std::string> names(n);
    for(int i=0;i<n;i++){
        memcpy(&mat[i].MatD3D,&mats[i],sizeof(Material));
        if(i<files.size()&&files[i]){
            auto s=(const wchar_t*)files[i];int size=WideCharToMultiByte(CP_ACP,0,s,-1,nullptr,0,nullptr,nullptr);
            names[i].resize(size);WideCharToMultiByte(CP_ACP,0,s,-1,names[i].data(),size,nullptr,nullptr);mat[i].pTextureFilename=names[i].data();
        }
    }
    return SUCCEEDED(D3DXSaveMeshToXW(file,m.get(),v.data(),mat.data(),nullptr,n,format));
}
bool clone(Model& m,int opt,const std::vector<Element>& e,Device& d,Model& dst){
    return m.get()&&d.get()&&!e.empty()&&SUCCEEDED(m.get()->CloneMesh(opt,declaration(e).data(),d.get(),dst.put()));
}
bool attributes(Model& m,std::vector<Range>& a){
    DWORD n=0;if(!m.get()||FAILED(m.get()->GetAttributeTable(nullptr,&n)))return false;a.resize(n);
    return n==0||SUCCEEDED(m.get()->GetAttributeTable(ptr(a.front()),&n));
}
}
