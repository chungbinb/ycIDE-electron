#include "../../lib/ecalc/include/yc_ecalc.hpp"
#include <cassert>
#include <cstring>
using namespace yccalc;
static Array vectorOf(std::initializer_list<double> list) {
    Array a(list.size());
    std::memcpy(a.data(),list.begin(),a.size()*sizeof(double));
    return a;
}
static double at(const Array& a,int i) {
    double n;
    std::memcpy(&n,&a.at(i),sizeof(n));
    return n;
}
static bool closeTo(double x,double y) {return std::abs(x-y)<1e-8;}
int main() {
    Decimal a,b;
    assert(a.parse(L"-90000000000000000000.50") && b.parse(L"2"));
    assert(a.mul(b).str()==L"-180000000000000000001.00");
    assert(a.divide(b,2).str()==L"-45000000000000000000.25");
    assert(a.rounded(0).str()==L"-90000000000000000001");
    assert(a.parse(L"9.99") && a.rounded(1).str()==L"10.0");
    assert(!a.parse(L"4..0") && a.str()==L"9.99");
    assert(a.save(L"decimal.txt",true) && b.load(L"decimal.txt",false) && !a.compare(b));
    Decimal base,powExp;
    assert(base.parse(L"123456789") && powExp.parse(L"3"));
    assert(base.pow(powExp).str()==L"1881676371789154860897069");
    assert(powExp.parse(L"-2") && std::abs(std::wcstold(base.pow(powExp).str().c_str(),nullptr)
        -1.0L/(123456789.0L*123456789.0L))<1e-30L);
    assert(powExp.parse(L"0.5"));
    Decimal invalid=base.pow(powExp);
    assert(invalid.str()==L"NaN" && !invalid.zero() && !invalid.valid());
    assert(!invalid.add(base).valid() && !base.mul(invalid).valid() && std::isnan(base.compare(invalid)));
    assert(base.parse(L"0") && powExp.parse(L"-1") && !base.pow(powExp).valid());
    assert(powExp.parse(L"0") && base.pow(powExp).str()==L"1");
    assert(powExp.parse(L"1") && base.pow(powExp).zero());
    assert(base.parse(L"1") && powExp.parse(L"4096") && base.pow(powExp).str()==L"1");
    assert(powExp.parse(L"-4096") && !base.pow(powExp).compare(base));
    assert(powExp.parse(L"4097") && !base.pow(powExp).valid());
    assert(powExp.parse(L"-4097") && !base.pow(powExp).valid());
    assert(base.parse(L"10") && powExp.parse(L"-2001") && !base.pow(powExp).zero());
    assert(base.parse(L"-2") && powExp.parse(L"3.00") && base.pow(powExp).str()==L"-8");
    assert(base.parse(L"-2") && powExp.parse(L"3") && base.pow(powExp).str()==L"-8");
    assert(!a.save(L"decimal.txt",false) && a.save(L"new.txt",false));
    auto m=vectorOf({2,1,1,2}),y=vectorOf({5,4});
    Array values,vectors,x,inv;
    double det;
    assert(solve(m,y,x,inv,det) && closeTo(det,3) && closeTo(at(x,0),2) && closeTo(at(x,1),1));
    bool ok=false;
    int count=0;
    eigen(m,2,values,vectors,count,ok);
    assert(ok && closeTo(at(values,0)+at(values,1),4) && closeTo(at(values,0)*at(values,1),3));
    auto lhs=vectorOf({1,2,3,4,5,6}),rhs=vectorOf({1,0,0,1,1,1});
    assert(matrix(13,lhs,3,&rhs,2)==vectorOf({4,5,10,11}));
    assert(matrix(19,lhs,3)==vectorOf({1,4,2,5,3,6}));
    auto singular=vectorOf({1,2,2,4});
    assert(!solve(singular,y,x,inv,det));
    auto real=vectorOf({1,2,3,4}),imag=vectorOf({0,0,0,0});
    assert(transform(real,imag,2,-1,0) && transform(real,imag,2,-1,1));
    assert(real==vectorOf({1,2,3,4}) && !transform(real,imag,3,0,0));
    Array lo,hi,range,sum,mean,var,sd,se,mode;
    assert(stats(real,1,lo,hi,range,sum,mean,var,sd,se,mode));
    assert(closeTo(at(mean,0),2.5) && closeTo(at(var,0),5./3));
    auto observed=vectorOf({3,5,7,9});
    Array coeff(2),pred,res,err;
    double error,r2,r;
    int bad;
    for(bool poly:{false,true}) {
        assert(fit(poly,real,1,observed,coeff,pred,res,error,err,r2,r,bad));
        assert(!bad && closeTo(at(coeff,0),1) && closeTo(at(coeff,1),2) && closeTo(r2,1));
    }
    double answer;
    assert(spline(real,observed,coeff) && interpolate(real,coeff,2.5,answer) && closeTo(answer,6));
    assert(closeTo(samples(real,1,0,3),7.5));
    assert(closeTo(integrate(30,0,1,L"x^3"),.25));
    assert(integral(L"sin(x)",std::acos(-1.),0,1e-10,answer) && closeTo(answer,2));
    assert(!integral(L"invalid(x)",1,0,1e-6,answer));
    assert(ode(0,1,1,1e-10,.1,1e-8,answer,ok,L"y") && ok && closeTo(answer,std::exp(1.)));
    assert(closeTo(incomplete(1,2,true),std::exp(-2.)));
    assert(closeTo(incomplete(1,2,false),1-std::exp(-2.)));
    assert(closeTo(betaRatio(2,2,.5),.5));
    assert(closeTo(bessel(50,0,1,bad),.7651976866));
    assert(closeTo(bessel(51,0,1,bad),1.2660658778));
    assert(closeTo(bessel(52,0,1,bad),.4210244382));
    assert(closeTo(orthogonal(2,0,0,0,bad),-.5));
    assert(closeTo(complexErf(1,1).real(),1.3161512817));
}
