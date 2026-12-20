#include "../include/yc_ecalc.hpp"
namespace yccalc {
// 三项递推，分别为物理学家 Hermite、多项式 Laguerre、第一类 Chebyshev。
double Functions::polynomial(int kind,int n,double a,double x) {
    double prev=1, value=kind==57 ? 2*x : kind==59 ? 1+a-x : x;
    for (int i=1;i<n && std::isfinite(value);++i) {
        double next=kind==57 ? 2*(x*value-i*prev) :
                    kind==59 ? ((2.0*i+1+a-x)*value-(i+a)*prev)/(i+1) :
                    2*x*value-prev;
        prev=value;
        value=next;
    }
    return value;
}
}

#include "decimal.inc"

#include "matrix.inc"

#include "fourier.inc"

#include "special.inc"
