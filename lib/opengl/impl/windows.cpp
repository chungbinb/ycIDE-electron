#include "../include/yc_opengl.hpp"
#include <algorithm>
#include <cmath>
#include <fstream>
#include <filesystem>
#include <array>
namespace ycgl{
PIXELFORMATDESCRIPTOR Format::native()const{
    return {sizeof(PIXELFORMATDESCRIPTOR),1,DWORD(标志),BYTE(像素类型),BYTE(色彩深度),BYTE(红色位),BYTE(红色转换位),BYTE(绿色位),BYTE(绿色转换位),BYTE(蓝色位),BYTE(蓝色转换位),BYTE(通道缓存),BYTE(通道转换位),BYTE(累计缓存位),BYTE(红色累计位),BYTE(绿色累计位),BYTE(蓝色累计位),BYTE(通道累计位),BYTE(cDepthBits),BYTE(cStencilBits),BYTE(辅助缓存位),BYTE(层类型),BYTE(保留位),DWORD(遮罩层),DWORD(可视遮罩层),DWORD(衰减遮罩层)};
}
int choose(H h,Format f){auto p=f.native();return ChoosePixelFormat((HDC)h,&p);}
bool set(H h,int i,Format f){auto p=f.native();return SetPixelFormat((HDC)h,i,&p);}
static std::vector<double> reals(const A& a){std::vector<double> d(a.size());if(!d.empty())memcpy(d.data(),a.data(),a.size()*8);return d;}
void load(const A& a){if(a.size()>=16)glLoadMatrixd(reals(a).data());}
void multiply(const A& a){if(a.size()>=16)glMultMatrixd(reals(a).data());}
void clip(int n,const A& a){if(a.size()>=4)glClipPlane(n,reals(a).data());}
void stipple(const A& a){if(a.size()>=128){B b(a.begin(),a.end());glPolygonStipple(b.data());}}
void textures(int n,A& a){if(n<=0||n>65536)return;std::vector<GLuint> ids(n);glGenTextures(n,ids.data());a.assign(ids.begin(),ids.end());}
void lists(const A& a){std::vector<GLuint> ids(a.begin(),a.end());glCallLists(ids.size(),GL_UNSIGNED_INT,ids.data());}
int remove(int n,const A& a){if(n<=0||n>int(a.size()))n=a.size();std::vector<GLuint> ids(a.begin(),a.begin()+n);glDeleteTextures(n,ids.data());return glGetError()?0:n;}
void align(int a){glPixelStorei(GL_UNPACK_ALIGNMENT,a);}
static bool upload(int l,int c,int w,int h,int f,const B& b,bool one){
    int n=f==GL_RGB||f==0x80e0?3:f==GL_RGBA||f==0x80e1?4:f==GL_LUMINANCE_ALPHA?2:1;
    if(w<1||h<1||w>32768||h>32768||b.size()<size_t(w)*h*n)return false;
    glPushClientAttrib(GL_CLIENT_PIXEL_STORE_BIT);align(1);glPixelStorei(GL_UNPACK_ROW_LENGTH,0);glPixelStorei(GL_UNPACK_SKIP_ROWS,0);glPixelStorei(GL_UNPACK_SKIP_PIXELS,0);
    if(one)glTexImage1D(GL_TEXTURE_1D,l,c,w,0,f,GL_UNSIGNED_BYTE,b.data());
    else glTexImage2D(GL_TEXTURE_2D,l,c,w,h,0,f,GL_UNSIGNED_BYTE,b.data());
    glPopClientAttrib();return glGetError()==0;
}
bool tex1(int l,int c,int w,int f,const B& b){return upload(l,c,w,1,f,b,true);}
bool tex2(int l,int c,int w,int h,int f,const B& b){return upload(l,c,w,h,f,b,false);}
void bits(int w,int h,float a,float b,float c,float d,const B& v){
    if(w<=0||w>32768||h<=0||v.size()<size_t((w+7)/8)*h)return;
    glPushClientAttrib(GL_CLIENT_PIXEL_STORE_BIT);align(1);glBitmap(w,h,a,b,c,d,v.data());glPopClientAttrib();
}
bool lead(const wchar_t* s,int i){
    int n=WideCharToMultiByte(936,0,s,-1,nullptr,0,nullptr,nullptr);B b(n);
    WideCharToMultiByte(936,0,s,-1,(char*)b.data(),n,nullptr,nullptr);
    return i>=0&&i<n&&IsDBCSLeadByteEx(936,b[i]);
}
bool font(H dc,int first,int count,int base,float dev,float ext,bool lines){
    if(count<=0||count>65536)return false;
    std::vector<GLYPHMETRICSFLOAT> m(count);return wglUseFontOutlinesW((HDC)dc,first,count,base,dev,ext,lines?WGL_FONT_LINES:WGL_FONT_POLYGONS,m.data());
}
std::wstring error(){auto e=glGetError();auto s=gluErrorString(e);std::wstring t;if(s)while(*s)t+=*s++;return t;}
int curve(double lo,double hi,const A& a){
    int n=a.size()/3;if(!n||n>256||a.size()%3)return 0;
    glMap1d(GL_MAP1_VERTEX_3,lo,hi,3,n,reals(a).data());return glGetError()?0:n;
}
int surface(double lo,double hi,int u,double l,double h,const A& a){
    if(u<1||u>256||a.size()%(u*3)||a.empty())return 0;int v=a.size()/(u*3);
    glMap2d(GL_MAP2_VERTEX_3,lo,hi,3,u,l,h,u*3,v,reals(a).data());return glGetError()?0:u*v;
}
int pick(int x,int y,int w,int h,void(*draw)(),A& out){
    if(!draw||w<=0||h<=0||!wglGetCurrentContext())return -1;
    GLint vp[4],mode;double p[16];glGetIntegerv(GL_VIEWPORT,vp);glGetIntegerv(GL_MATRIX_MODE,&mode);glGetDoublev(GL_PROJECTION_MATRIX,p);
    std::vector<GLuint> buf(65536);glSelectBuffer(buf.size(),buf.data());glRenderMode(GL_SELECT);
    glInitNames();glMatrixMode(GL_PROJECTION);glPushMatrix();glLoadIdentity();gluPickMatrix(x,vp[3]-y,w,h,vp);glMultMatrixd(p);
    glMatrixMode(GL_MODELVIEW);draw();glMatrixMode(GL_PROJECTION);glPopMatrix();glMatrixMode(mode);
    int hits=glRenderMode(GL_RENDER);size_t n=0;
    for(int i=0;i<hits&&n<buf.size();i++)n+=3+buf[n];
    out.assign(buf.begin(),buf.begin()+std::min(n,buf.size()));return hits;
}
static bool coords(bool inverse,double a,double b,double c,double& x,double& y,double& z){
    if(!wglGetCurrentContext())return false;
    double model[16],p[16];int v[4];glGetDoublev(GL_MODELVIEW_MATRIX,model);glGetDoublev(GL_PROJECTION_MATRIX,p);glGetIntegerv(GL_VIEWPORT,v);
    return (inverse?gluUnProject:gluProject)(a,b,c,model,p,v,&x,&y,&z)!=0;
}
bool project(double a,double b,double c,double& x,double& y,double& z){return coords(false,a,b,c,x,y,z);}
bool unproject(double a,double b,double c,double& x,double& y,double& z){return coords(true,a,b,c,x,y,z);}
using Point=std::array<double,3>;
static void poly(int k,double size){
    std::vector<Point> pts;
    const double g=(1+sqrt(5.0))/2;
    for(double a:{-1.,1.})for(double b:{-1.,1.}){
        for(double c:{-1.,1.})if(k==85||k==91||k==95&&a*b*c>0)pts.push_back({a,b,c});
        if(k==91||k==97)for(int i=0;i<3;i++){Point p{};p[i]=a*(k==91?1/g:1);p[(i+1)%3]=b*g;pts.push_back(p);}
    }
    if(k==93)for(int i=0;i<3;i++)for(double a:{-1.,1.}){Point p{};p[i]=a;pts.push_back(p);}
    auto dot=[](Point a,Point b){return a[0]*b[0]+a[1]*b[1]+a[2]*b[2];};
    auto sub=[](Point a,Point b){for(int i=0;i<3;i++)a[i]-=b[i];return a;};
    auto cross=[](Point a,Point b){return Point{a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]};};
    for(int i=0;i<pts.size();i++)for(int j=i+1;j<pts.size();j++)for(int l=j+1;l<pts.size();l++){
        auto a=pts[i],u=sub(pts[j],a),n=cross(u,sub(pts[l],a));double len=sqrt(dot(n,n));if(len<1e-6)continue;
        if(dot(n,a)<0)len=-len;for(auto& e:n)e/=len;
        std::vector<int> face;bool ok=true;Point center{};
        for(int q=0;q<pts.size();q++){
            double d=dot(n,sub(pts[q],a));if(d>1e-6){ok=false;break;}
            if(abs(d)<1e-6){face.push_back(q);for(int f=0;f<3;f++)center[f]+=pts[q][f];}
        }
        if(!ok||face.size()<3||face[0]!=i||face[1]!=j||face[2]!=l)continue;
        for(auto& e:center)e/=face.size();auto v=cross(n,u);
        auto angle=[&](int q){auto p=sub(pts[q],center);return atan2(dot(v,p),dot(u,p));};
        std::sort(face.begin(),face.end(),[&](int x,int y){return angle(x)<angle(y);});
        glBegin(GL_POLYGON);glNormal3dv(n.data());for(int q:face){auto p=pts[q];for(auto& e:p)e*=size;glVertex3dv(p.data());}glEnd();
    }
}
void solid(int k,double a,double b,double c,int d,int e){
    bool wire=k>=104?k==105:k%2==0;if(wire)--k;
    glPushAttrib(GL_POLYGON_BIT|GL_CURRENT_BIT);glPolygonMode(GL_FRONT_AND_BACK,wire?GL_LINE:GL_FILL);
    if(k==89){
        int m=std::clamp(int(c),3,512),n=std::clamp(d,3,512);
        for(int i=0;i<m;i++){
            glBegin(GL_QUAD_STRIP);
            for(int j=0;j<=n;j++)for(int f:{1,0}){
                double u=6.283185307*j/n,v=6.283185307*(i+f)/m;
                glNormal3d(cos(u)*cos(v),sin(u)*cos(v),sin(v));
                glVertex3d((b+a*cos(v))*cos(u),(b+a*cos(v))*sin(u),a*sin(v));
            }glEnd();
        }
    }else if(k==85||k>=91&&k<=97)poly(k,k==85?a/2:1);
    else if(auto q=gluNewQuadric()){
        if(k==83)gluSphere(q,a,std::clamp(int(b),3,512),std::clamp(int(c),2,512));
        else gluCylinder(q,a,k==87?0:k==99?a:b,k==104?c:b,std::clamp(k==104?d:int(c),3,512),std::clamp(k==104?e:d,1,512));
        gluDeleteQuadric(q);
    }glPopAttrib();
}
static bool uploadBGRA(B& pixels,int w,int h,int key){
    for(size_t i=0;i<pixels.size();i+=4){
        std::swap(pixels[i],pixels[i+2]);
        if(key>=0&&RGB(pixels[i],pixels[i+1],pixels[i+2])==key)pixels[i+3]=0;
    }
    return tex2(0,4,w,h,GL_RGBA,pixels);
}
bool bitmap(const wchar_t* file,int key){
    HBITMAP bm=(HBITMAP)LoadImageW(nullptr,file,IMAGE_BITMAP,0,0,LR_LOADFROMFILE|LR_CREATEDIBSECTION);
    if(!bm)return false;
    BITMAP info{};GetObjectW(bm,sizeof info,&info);
    int w=info.bmWidth,h=info.bmHeight;if(w<=0||h<=0||1LL*w*h>32000000){DeleteObject(bm);return false;}
    BITMAPINFO bi{};bi.bmiHeader={40,w,h,1,32,BI_RGB};
    B b(w*h*4);auto dc=CreateCompatibleDC(nullptr);int n=GetDIBits(dc,bm,0,h,b.data(),&bi,DIB_RGB_COLORS);
    DeleteDC(dc);DeleteObject(bm);for(size_t i=3;i<b.size();i+=4)b[i]=255;return n==h&&uploadBGRA(b,w,h,key);
}
bool tga(const wchar_t* file,int key,int& w,int& h){
    std::ifstream in(std::filesystem::path(file),std::ios::binary);unsigned char hdr[18];
    if(!in.read((char*)hdr,18)||hdr[1]||hdr[2]!=2&&hdr[2]!=10||hdr[16]!=24&&hdr[16]!=32)return false;
    w=hdr[12]+256*hdr[13];h=hdr[14]+256*hdr[15];if(!w||!h||1LL*w*h>32000000)return false;
    in.ignore(hdr[0]);B data(w*h*4,255);unsigned char px[4]={0,0,0,255};
    for(int i=0;i<w*h;){
        int code=hdr[2]==10?in.get():0,n=(code&127)+1;
        if(code<0||i+n>w*h)return false;
        for(int j=0;j<n;j++,i++){
            if((!j||code<128)&&!in.read((char*)px,hdr[16]/8))return false;
            int x=i%w,y=i/w;if(hdr[17]&32)y=h-1-y;if(hdr[17]&16)x=w-1-x;
            memcpy(data.data()+4*(y*w+x),px,4);
        }
    }
    return uploadBGRA(data,w,h,key);
}
struct Mesh{std::vector<std::array<float,3>> vertices;std::vector<std::array<unsigned short,4>> faces;std::vector<std::array<float,2>> uv;};
bool model(const wchar_t* file,int id,A& textures){
    std::ifstream in(std::filesystem::path(file),std::ios::binary|std::ios::ate);
    if(!in||in.tellg()<6||in.tellg()>64000000||id<=0)return false;
    B buf((size_t)in.tellg());in.seekg(0);if(!in.read((char*)buf.data(),buf.size()))return false;
    std::vector<Mesh> meshes;std::vector<std::wstring> images;
    auto parse=[&](auto& self,size_t i,size_t end,int depth)->bool{
        if(depth>16)return false;
        while(i+6<=end){
            unsigned short type;unsigned length;memcpy(&type,&buf[i],2);memcpy(&length,&buf[i+2],4);
            if(length<6||i+length>end)return false;
            size_t next=i+length;i+=6;
            if(type==0x4000){while(i<next&&buf[i])i++;if(i==next)return false;++i;}
            if(type==0x4100)meshes.emplace_back();
            if(type==0x4d4d||type==0x3d3d||type==0x4000||type==0x4100||type==0xafff||type==0xa200){
                if(!self(self,i,next,depth+1))return false;
            }else if(type==0xa300){
                std::wstring name;while(i<next&&buf[i])name+=buf[i++];
                if(!name.empty()&&name.find_first_of(L"\\/:")==std::wstring::npos)images.push_back(name);
            }else if(type==0x4110||type==0x4120||type==0x4140){
                if(meshes.empty()||i+2>next)return false;
                unsigned short n;memcpy(&n,&buf[i],2);i+=2;
                auto read=[&](auto& v){size_t len=n*sizeof(v[0]);if(i+len>next)return false;v.resize(n);if(n)memcpy(v.data(),buf.data()+i,len);return true;};
                auto& m=meshes.back();if(!(type==0x4110?read(m.vertices):type==0x4120?read(m.faces):read(m.uv)))return false;
            }i=next;
        }return i==end;
    };
    if(!parse(parse,0,buf.size(),0)||meshes.empty())return false;
    for(auto& m:meshes)for(auto& f:m.faces)for(int j=0;j<3;j++)if(f[j]>=m.vertices.size())return false;
    textures.clear();for(auto& image:images){
        GLuint tex;glGenTextures(1,&tex);glBindTexture(GL_TEXTURE_2D,tex);
        if(bitmap((std::filesystem::path(file).parent_path()/image).c_str(),-1))textures.push_back(tex);else glDeleteTextures(1,&tex);
    }
    glNewList(id,GL_COMPILE);
    int index=0;
    for(auto& m:meshes){
        if(index<textures.size())glBindTexture(GL_TEXTURE_2D,textures[index++]);
        glBegin(GL_TRIANGLES);for(auto& f:m.faces)for(int j=0;j<3;j++){
            if(f[j]<m.uv.size())glTexCoord2fv(m.uv[f[j]].data());glVertex3fv(m.vertices[f[j]].data());
        }glEnd();
    }
    glEndList();return glGetError()==0;
}
}
