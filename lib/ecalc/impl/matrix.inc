#include <cstring>
#include <numeric>
#include <map>
namespace yccalc {
// IDE 数组每个槽位按位保存 double。
using Vec=std::vector<double>;
static Vec read(const Array& a) {
    Vec v(a.size());
    if(a.size()) std::memcpy(v.data(),a.data(),a.size()*8);
    return v;
}
static Array pack(const Vec& v) {
    Array a(v.size());
    if(v.size()) std::memcpy(a.data(),v.data(),v.size()*8);
    return a;
}
static int width(const Vec& v,int cols) {
    if(cols<=0) cols=int(std::sqrt(v.size()));
    return cols>0 && v.size()%cols==0 ? cols : 0;
}
// 部分选主元的 Gauss-Jordan 消元。
static bool invert(Vec a,Vec& inv,double& det) {
    int n=int(std::sqrt(a.size()));
    det=0;
    if(!n || size_t(n)*n!=a.size()) return false;
    inv.assign(a.size(),0);
    for(int i=0;i<n;i++) inv[i*n+i]=1;
    double product=1;
    for(int i=0;i<n;i++) {
        int p=i;
        for(int j=i+1;j<n;j++) if(std::abs(a[j*n+i])>std::abs(a[p*n+i])) p=j;
        if(!a[p*n+i]) return false;
        if(p!=i) {
            product=-product;
            for(int k=0;k<n;k++) {
                std::swap(a[i*n+k],a[p*n+k]);
                std::swap(inv[i*n+k],inv[p*n+k]);
            }
        }
        double pivot=a[i*n+i];
        product*=pivot;
        for(int k=0;k<n;k++) { a[i*n+k]/=pivot; inv[i*n+k]/=pivot; }
        for(int j=0;j<n;j++) if(j!=i) {
            double f=a[j*n+i];
            for(int k=0;k<n;k++) { a[j*n+k]-=f*a[i*n+k]; inv[j*n+k]-=f*inv[i*n+k]; }
        }
    }
    det=product;
    return true;
}
Array matrix(int op,Array& lhs,int cols,Array* rhs,int other,double factor) {
    Vec a=read(lhs),b=rhs?read(*rhs):Vec{},out;
    int n=width(a,cols);
    if(op==22) { for(auto& x:a) x*=factor; return pack(a); }
    if(!n || a.empty()) return {0};
    int m=int(a.size()/n);
    if(op==13) {
        int k=width(b,other);
        if(!k || b.size()/k!=size_t(n) || size_t(m)*k>INT32_MAX) return {0};
        out.resize(size_t(m)*k);
        for(int i=0;i<m;i++) for(int j=0;j<k;j++) for(int l=0;l<n;l++)
            out[i*k+j]+=a[i*n+l]*b[l*k+j];
    } else if(op==15) {
        if(a.size()!=b.size() || n!=width(b,other)) return {0};
        out=a;
        for(size_t i=0;i<a.size();i++) out[i]+=b[i];
    } else if(op==17) {
        double d;
        if(m!=n || !invert(a,out,d)) return {0};
    } else {
        out.resize(a.size());
        for(int i=0;i<m;i++) for(int j=0;j<n;j++) out[j*m+i]=a[i*n+j];
    }
    return pack(out);
}
void eigen(Array& data,int cols,Array& values,Array& vectors,int& count,bool& ok) {
    Vec a=read(data),v(a.size());
    int n=width(a,cols);
    count=ok=0;
    if(!n || size_t(n)*n!=a.size()) return;
    for(int i=0;i<n;i++) {
        v[i*n+i]=1;
        for(int j=0;j<i;j++) if(a[i*n+j]!=a[j*n+i]) return;
    }
    // 实对称矩阵的 Jacobi 旋转。
    for(;count<50LL*n*n;count++) {
        int p=0,q=0;
        double largest=0;
        for(int i=0;i<n;i++) for(int j=0;j<i;j++) if(std::abs(a[i*n+j])>largest) {
            largest=std::abs(a[i*n+j]); p=i; q=j;
        }
        if(largest<1e-12) { ok=1; break; }
        double theta=0.5*std::atan2(2*a[p*n+q],a[q*n+q]-a[p*n+p]);
        double c=std::cos(theta),s=std::sin(theta);
        auto rotate=[&](double& x,double& y){double t=c*x-s*y; y=s*x+c*y; x=t;};
        for(int i=0;i<n;i++) rotate(a[p*n+i],a[q*n+i]);
        for(int i=0;i<n;i++) { rotate(a[i*n+p],a[i*n+q]); rotate(v[i*n+p],v[i*n+q]); }
    }
    Vec d(n);
    for(int i=0;i<n;i++) d[i]=a[i*n+i];
    values=pack(d); vectors=pack(v);
}
bool solve(Array& a,Array& b,Array& x,Array& inverse,double& det) {
    Vec inv,y=read(b),z(y.size());
    if(y.size()*y.size()!=a.size() || !invert(read(a),inv,det)) return false;
    for(size_t i=0;i<y.size();i++) for(size_t j=0;j<y.size();j++) z[i]+=inv[i*y.size()+j]*y[j];
    x=pack(z); inverse=pack(inv);
    return true;
}
bool stats(Array& data,int cols,Array& lo,Array& hi,Array& range,Array& sum,Array& avg,Array& variance,Array& sd,Array& se,Array& mode) {
    Vec a=read(data);
    if(a.empty()) return false;
    int n=std::max(1,cols);
    if(a.size()%n) return false;
    Vec result[9];
    for(int j=0;j<n;j++) {
        std::map<double,int> counts;
        double min=a[j],max=min,total=0,mean=0,m2=0,k=0,common=0;
        int best=0;
        for(size_t i=j;i<a.size();i+=n) {
            double x=a[i],delta=x-mean;
            if(!std::isfinite(x)) return false;
            min=std::min(min,x); max=std::max(max,x); total+=x;
            mean+=delta/++k; m2+=delta*(x-mean);
            if(++counts[x]>best) {best=counts[x]; common=x;}
        }
        double var=k>1?m2/(k-1):0;
        int r=0;
        for(double x:{min,max,max-min,total,mean,var,std::sqrt(var),std::sqrt(var/k),common}) result[r++].push_back(x);
    }
    int r=0;
    for(auto dest:{&lo,&hi,&range,&sum,&avg,&variance,&sd,&se,&mode}) *dest=pack(result[r++]);
    return true;
}
bool fit(bool poly,Array& data,int cols,Array& observations,Array& coefficients,Array& predicted,Array& residual,double& error,Array& errors,double& r2,double& r,int& singular) {
    Vec a=read(data),y=read(observations);
    int n=int(y.size()),p=poly?int(coefficients.size()):cols+1;
    singular=1;
    if(p<1 || n<=p || size_t(n)*p>INT32_MAX || a.size()!=size_t(n)*(poly?1:cols)) return false;
    Vec x(n*p,1),normal(p*p),rhs(p),inv,b(p),pred(n),res(n),err(p);
    for(int i=0;i<n;i++) for(int j=1;j<p;j++) x[i*p+j]=poly?x[i*p+j-1]*a[i]:a[i*cols+j-1];
    for(int i=0;i<n;i++) for(int j=0;j<p;j++) {
        rhs[j]+=x[i*p+j]*y[i];
        for(int k=0;k<p;k++) normal[j*p+k]+=x[i*p+j]*x[i*p+k];
    }
    double det;
    if(!invert(normal,inv,det)) return false;
    for(int i=0;i<p;i++) for(int j=0;j<p;j++) b[i]+=inv[i*p+j]*rhs[j];
    double mean=std::accumulate(y.begin(),y.end(),0.0)/n,ss=0,total=0;
    for(int i=0;i<n;i++) {
        for(int j=0;j<p;j++) pred[i]+=x[i*p+j]*b[j];
        res[i]=y[i]-pred[i]; ss+=res[i]*res[i]; total+=(y[i]-mean)*(y[i]-mean);
    }
    error=std::sqrt(ss/(n-p));
    for(int j=0;j<p;j++) err[j]=error*std::sqrt(inv[j*p+j]);
    r2=total?1-ss/total:double(ss==0); r=std::sqrt(std::max(0.,r2));
    coefficients=pack(b); predicted=pack(pred); residual=pack(res); errors=pack(err); singular=0;
    return true;
}
bool spline(Array& ax,Array& ay,Array& out) {
    Vec x=read(ax),y=read(ay);
    int n=int(x.size());
    if(n<2 || y.size()!=x.size()) return false;
    Vec h(n),u(n),v(n),c(n),coef(n*4);
    for(int i=0;i<n-1;i++) if((h[i]=x[i+1]-x[i])<=0) return false;
    for(int i=1;i<n-1;i++) {
        double p=2*(h[i-1]+h[i])-h[i-1]*u[i-1];
        u[i]=h[i]/p;
        v[i]=(3*((y[i+1]-y[i])/h[i]-(y[i]-y[i-1])/h[i-1])-h[i-1]*v[i-1])/p;
    }
    for(int i=n-2;i>=0;i--) {
        c[i]=v[i]-u[i]*c[i+1];
        coef[4*i]=y[i];
        coef[4*i+1]=(y[i+1]-y[i])/h[i]-h[i]*(2*c[i]+c[i+1])/3;
        coef[4*i+2]=c[i]; coef[4*i+3]=(c[i+1]-c[i])/(3*h[i]);
    }
    out=pack(coef);
    return true;
}
bool interpolate(Array& ax,Array& ac,double t,double& value) {
    Vec x=read(ax),c=read(ac);
    if(x.size()<2 || c.size()<4*(x.size()-1) || !(t>=x.front() && t<=x.back()) || !std::is_sorted(x.begin(),x.end())) return false;
    size_t i=std::min(x.size()-2,size_t(std::upper_bound(x.begin(),x.end(),t)-x.begin()-1));
    double d=t-x[i];
    value=c[i*4]+d*(c[i*4+1]+d*(c[i*4+2]+d*c[i*4+3]));
    return true;
}

}
