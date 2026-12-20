namespace yccalc {
constexpr double pi=3.14159265358979323846;
static bool power2(int n) { return n>0 && !(n&(n-1)); }
static void fft(Complex* a,int n,int step,bool inverse) {
    for(int i=1,j=0;i<n;i++) {
        int bit=n>>1;
        while(j&bit) { j^=bit; bit>>=1; }
        j^=bit;
        if(i<j) std::swap(a[i*step],a[j*step]);
    }
    for(int len=2;len<=n;len*=2) {
        auto root=std::polar(1.,(inverse?2:-2)*pi/len);
        for(int i=0;i<n;i+=len) {
            Complex w=1;
            for(int k=0;k<len/2;k++,w*=root) {
                auto& u=a[(i+k)*step];
                auto& v=a[(i+k+len/2)*step];
                auto t=v*w;
                v=u-t; u+=t;
            }
        }
    }
    if(inverse) for(int i=0;i<n;i++) a[i*step]/=n;
}
bool transform(Array& xr,Array& xi,int n,int window,int inverse) {
    Vec a=read(xr),b=read(xi);
    if(!power2(n)||n>1048576||a.size()!=b.size() || a.size()<size_t(n) || window>5 || window< -1) return false;
    int rows=window==-1?int(a.size()/n):1;
    if(!power2(rows)||rows>1048576|| (window==-1 && size_t(rows)*n!=a.size())) return false;
    std::vector<Complex> v(a.size());
    for(size_t i=0;i<size_t(n)*rows;i++) {
        double t=n==1?0.5:double(i)/(n-1),s=2*t-1,w=1;
        if(window==1) w=1-std::abs(s);
        if(window==2) w=0.5-0.5*std::cos(2*pi*t);
        if(window==3) w=1-s*s;
        if(window==4) w=0.54-0.46*std::cos(2*pi*t);
        if(window==5) w=(7938-9240*std::cos(2*pi*t)+1430*std::cos(4*pi*t))/18608;
        v[i]=Complex(a[i],b[i])*w;
    }
    for(int i=0;i<rows;i++) fft(v.data()+i*n,n,1,inverse);
    if(rows>1) for(int j=0;j<n;j++) fft(v.data()+j,rows,n,inverse);
    for(size_t i=0;i<size_t(n)*rows;i++) { a[i]=v[i].real(); b[i]=v[i].imag(); }
    xr=pack(a); xi=pack(b);
    return true;
}
bool spectrum(Array& xr,Array& xi,double dt) {
    int n=int(xr.size());
    if(dt<=0 || !transform(xr,xi,n,0,0)) return false;
    Vec a=read(xr),b=read(xi);
    for(int i=0;i<n;i++) {
        a[i]=(a[i]*a[i]+b[i]*b[i])*dt/n;
        b[i]=i/(n*dt);
    }
    xr=pack(a); xi=pack(b);
    return true;
}
static double simpson(const Vec& a,double h,int l,int r) {
    if(l<0 || r<=l || size_t(r)>=a.size()) return 0;
    if(r-l==1) return h*(a[r]+a[l])/2;
    double s=0;
    if((r-l)%2) {
        s=3*h*(a[r]+3*a[r-1]+3*a[r-2]+a[r-3])/8;
        r-=3;
    }
    for(int i=l;i<r;i+=2) s+=h*(a[i]+4*a[i+1]+a[i+2])/3;
    return s;
}
double samples(Array& a,double h,int l,int r) { return simpson(read(a),h,l,r); }
// 表达式仅接受数学运算与列出的函数，不运行脚本。
struct Expression {
    const wchar_t* p;
    double x,y;
    int depth=0;
    bool take(wchar_t c) {
        while(*p==' ' || *p=='\t') ++p;
        if(*p!=c) return false;
        ++p; return true;
    }
    double term(int level=0) {
        if(++depth>64) throw 1;
        double a;
        if(take('+')) a=term(3);
        else if(take('-')) a=-term(3);
        else if(take('(')) { a=term(); if(!take(')')) throw 1; }
        else if((*p>='0'&&*p<='9') || *p=='.') {
            wchar_t* end;
            a=std::wcstod(p,&end);
            if(end==p) throw 1;
            p=end;
        } else {
            std::wstring name;
            while((*p>='a'&&*p<='z')||(*p>='A'&&*p<='Z')) name+=wchar_t(*p++|32);
            if(name==L"x") a=x;
            else if(name==L"y") a=y;
            else if(name==L"pi") a=pi;
            else if(name==L"e") a=std::exp(1.);
            else {
                if(!take('(')) throw 1;
                a=term();
                if(!take(')')) throw 1;
                if(name==L"sin") a=std::sin(a);
                else if(name==L"cos") a=std::cos(a);
                else if(name==L"tan") a=std::tan(a);
                else if(name==L"sqrt") a=std::sqrt(a);
                else if(name==L"abs") a=std::abs(a);
                else if(name==L"exp") a=std::exp(a);
                else if(name==L"log"||name==L"ln") a=std::log(a);
                else throw 1;
            }
        }
        for(;;) {
            if(level<=1 && take('+')) a+=term(2);
            else if(level<=1 && take('-')) a-=term(2);
            else if(level<=2 && take('*')) a*=term(3);
            else if(level<=2 && take('/')) a/=term(3);
            else if(level<=3 && take('^')) a=std::pow(a,term(3));
            else break;
        }
        --depth; return a;
    }
    double eval() {
        if(!p) throw 1;
        double a=term();
        if(*p || !std::isfinite(a)) throw 1;
        return a;
    }
};
double integrate(int n,double l,double r,const wchar_t* s) {
    if(n<1 || n>1048576 || r<=l) return NAN;
    Vec a(n+1);
    double h=(r-l)/n;
    try { for(int i=0;i<=n;i++) a[i]=Expression{s,l+i*h,0}.eval(); }
    catch(...) {return NAN;}
    return simpson(a,h,0,n);
}
bool integral(const wchar_t* s,double r,double l,double eps,double& out) {
    if(eps<=0) return false;
    double prev=integrate(4,l,r,s);
    for(int i=8;i<=1048576;i*=2) {
        double next=integrate(i,l,r,s);
        if(!std::isfinite(next)) return false;
        if(std::abs(next-prev)<=15*eps) { out=next+(next-prev)/15; return true; }
        prev=next;
    }
    return false;
}
bool ode(double x,double y,double goal,double tol,double h,double minStep,double& out,bool& ok,const wchar_t* s) {
    ok=0;
    if(!(h>0 && minStep>0 && tol>0)) return false;
    auto f=[&](double a,double b){return Expression{s,a,b}.eval();};
    auto rk=[&](double a,double b,double d) {
        double k1=f(a,b),k2=f(a+d/2,b+d*k1/2),k3=f(a+d/2,b+d*k2/2),k4=f(a+d,b+d*k3);
        return b+d*(k1+2*k2+2*k3+k4)/6;
    };
    try {
        for(int i=0;i<100000 && x!=goal;i++) {
            double d=std::copysign(std::min(h,std::abs(goal-x)),goal-x);
            double full=rk(x,y,d),half=rk(x+d/2,rk(x,y,d/2),d/2);
            if(std::abs(half-full)>15*tol) { h/=2; if(h<minStep) return false; continue; }
            x+=d; y=half+(half-full)/15;
        }
    } catch(...) { return false; }
    if(x!=goal || !std::isfinite(y)) return false;
    out=y; ok=1; return true;
}
}
