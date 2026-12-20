namespace yccalc {
// 归一化不完全 Gamma，按区间选级数或连分式。
static double bounded(double x) { return std::abs(x)<1e-280?std::copysign(1e-280,x):x; }
double incomplete(double a,double x,bool upper) {
    if(a<=0 || x<0) return NAN;
    if(x==0) return upper?1:0;
    double scale=std::exp(a*std::log(x)-x-std::lgamma(a));
    if(x<a+1) {
        double term=1/a,sum=term;
        for(int i=1;i<=10000;i++) {
            term*=x/(a+i); sum+=term;
            if(term<=sum*1e-15) return upper?1-scale*sum:scale*sum;
        }
    } else {
        double b=x+1-a,c=1e280,d=1/b,h=d;
        for(int i=1;i<=10000;i++) {
            double t=i*(a-i); b+=2;
            c=bounded(b+t/c); d=1/bounded(b+t*d); h*=c*d;
            if(std::abs(c*d-1)<1e-15) return upper?scale*h:1-scale*h;
        }
    }
    return NAN;
}
double betaRatio(double a,double b,double x) {
    if(a<=0 || b<=0 || x<0 || x>1) return NAN;
    if(x==0 || x==1) return x;
    bool reverse=x>(a+1)/(a+b+2);
    if(reverse) { std::swap(a,b); x=1-x; }
    double f=std::exp(std::lgamma(a+b)-std::lgamma(a)-std::lgamma(b)+a*std::log(x)+b*std::log1p(-x))/a;
    double c=1,d=1/bounded(1-(a+b)*x/(a+1)),h=d;
    for(int m=1;m<=10000;m++) {
        double p=a+2*m;
        for(double t:{m*(b-m)*x/((p-1)*p),-(a+m)*(a+b+m)*x/(p*(p+1))}) {
            c=bounded(1+t/c); d=1/bounded(1+t*d); h*=c*d;
        }
        if(std::abs(c*d-1)<1e-15) return reverse?1-f*h:f*h;
    }
    return NAN;
}
double bessel(int kind,double v,double x,int& error) {
    error=0;
    if(v<0 || (x<0 && (kind==52 || v!=std::floor(v)))) { error=2; return 0; }
    if(kind==52 && x==0) { error=1; return 0; }
    double t=std::abs(x);
    if(kind==52) {
        // K_v(x) 的积分表示，使用对数计算避免 cosh(v*t) 溢出。
        auto f=[&](double u) {
            double a=v*u;
            return std::exp(-x*std::cosh(u)+a+std::log1p(std::exp(-2*a))-std::log(2.0));
        };
        double end=std::min(700.,std::asinh(v/x)+std::acosh(1+45/x));
        double h=end/2048,sum=f(0)+f(end);
        for(int i=1;i<2048;i++) sum+=(i%2?4:2)*f(h*i);
        return h*sum/3;
    }
    double sign=x<0 && std::fmod(v,2.)==1 ? -1:1;
    if(!t) return v==0;
    if(kind==50 && v==std::floor(v) && v<100000) return sign*::_jn(int(v),t);
    long double term=std::exp(v*std::log(t/2)-std::lgamma(v+1)),sum=term;
    for(int i=1;i<=10000;i++) {
        term*=(kind==50?-1:1)*t*t/(4*i*(v+i)); sum+=term;
        if(std::abs(term)<std::abs(sum)*1e-18 || term==0) break;
    }
    return sign*double(sum);
}
double orthogonal(int n,double a,double b,double x,int& error) {
    error=n<=0?3:a<=-1||b<=-1?4:0;
    if(error) return 0;
    double prev=1,value=((2+a+b)*x+a-b)/2;
    for(int i=2;i<=n && std::isfinite(value);i++) {
        double k=i,s=2*k+a+b;
        double next=((s-1)*(s*(s-2)*x+a*a-b*b)*value-2*(k+a-1)*(k+b-1)*s*prev)/(2*k*(k+a+b)*(s-2));
        prev=value; value=next;
    }
    return value;
}
Complex complexErf(double x,double y) {
    if(y==0) return {std::erf(x),0};
    if(x<0) return -complexErf(-x,-y);
    Complex z(x,y);
    if(std::abs(z)>5.5) {
        Complex term=1,sum=1;
        for(int i=1;i<=30;i++) {
            term*=-(2.*i-1)/(2.*z*z); sum+=term;
            if(std::abs(term)<1e-16) break;
        }
        return 1.-std::exp(-z*z)*sum/(z*std::sqrt(pi));
    }
    Complex term=z,sum=z;
    for(int i=1;i<200;i++) {
        term*=-z*z/double(i);
        sum+=term/(2.*i+1);
        if(std::abs(term)<1e-16) break;
    }
    return 2.*sum/std::sqrt(pi);
}
}
