#pragma once
#include <complex>
extern "C" int krnln_UBound(void*,int);
#include <cmath>
namespace yccalc {
using Complex=std::complex<double>;
struct Functions {
    template<class T> double gammaValue(double x,T& error) const {
        error=x==0 ? 1 : x<0 ? 2 : 0;
        return error ? 0 : std::tgamma(x);
    }
    template<class T> double beta(double x,double y,T& error) const {
        error=x==0 || y==0 ? 1 : x<0 || y<0 ? 2 : 0;
        return error ? 0 : std::exp(std::lgamma(x)+std::lgamma(y)-std::lgamma(x+y));
    }
    static double polynomial(int kind,int n,double a,double x);
    template<class T> double evaluate(int kind,int n,double a,double x,T& error) const {
        error=n<=0 ? 3 : a<=-1 ? 4 : 0;
        return error ? 0 : polynomial(kind,n,a,x);
    }
};
}

#include <string>
#include <vector>
#include <cstdint>
namespace yccalc {
struct Decimal {
    std::string digits="0";
    int scale=0;
    bool negative=false;
    void normalize();
    bool parse(const wchar_t*);
    bool load(const wchar_t*,bool);
    bool save(const wchar_t*,bool) const;
    bool number(double);
    bool number(const wchar_t* s) { return parse(s); }
    template<class T> bool number(T x) {
        if constexpr(std::is_integral_v<T>) return parse(std::to_wstring(x).c_str());
        else return number(double(x));
    }
    std::wstring str() const;
    int type() const;
    int character(int i) const;
    long long integer() const;
    bool zero() const { return digits=="0"; }
    // 空数字串只表示无效结果，普通的零始终有一个数字。
    static Decimal invalid() { return Decimal{""}; }
    bool valid() const { return !digits.empty(); }
    double compare(const Decimal&) const;
    Decimal neg() const;
    Decimal add(Decimal) const;
    Decimal mul(const Decimal&) const;
    Decimal divide(Decimal,int) const;
    Decimal pow(const Decimal&) const;
    Decimal trunc(int n=0) const;
    Decimal rounded(int) const;
    Decimal trig(int,int) const;
    bool trim();
};
}

namespace yccalc {
using Array=std::vector<long long>;
struct Numeric {};
Array matrix(int,Array&,int,Array* =nullptr,int=0,double=0);
void eigen(Array&,int,Array&,Array&,int&,bool&);
bool solve(Array&,Array&,Array&,Array&,double&);
bool stats(Array&,int,Array&,Array&,Array&,Array&,Array&,Array&,Array&,Array&,Array&);
bool fit(bool,Array&,int,Array&,Array&,Array&,Array&,double&,Array&,double&,double&,int&);
bool spline(Array&,Array&,Array&);
bool interpolate(Array&,Array&,double,double&);
bool transform(Array&,Array&,int,int,int);
bool spectrum(Array&,Array&,double);
double samples(Array&,double,int,int);
}

namespace yccalc {
double integrate(int,double,double,const wchar_t*);
bool integral(const wchar_t*,double,double,double,double&);
bool ode(double,double,double,double,double,double,double&,bool&,const wchar_t*);
}

namespace yccalc {
double incomplete(double,double,bool);
double betaRatio(double,double,double);
double bessel(int,double,double,int&);
double orthogonal(int,double,double,double,int&);
Complex complexErf(double,double);
}
