#include <algorithm>
#include <cstdio>
#include <io.h>
#include <fcntl.h>
#include <sys/stat.h>
#include <limits>
#include <sstream>
#include <iomanip>
namespace yccalc {
using Digits=std::string;
static void strip(Digits& a) {
    auto i=a.find_first_not_of('0');
    if(i==Digits::npos) a="0"; else a.erase(0,i);
}
void Decimal::normalize() {
    strip(digits);
    if(zero()) negative=false;
}
bool Decimal::parse(const wchar_t* s) {
    if(!s || !*s) return false;
    Decimal d;
    d.negative=*s=='-';
    if (*s=='+' || *s=='-') ++s;
    bool point=false;
    d.digits.clear();
    for(;*s;++s) {
        if(*s=='.' && !point) { point=true; continue; }
        if(*s<'0'||*s>'9') return false;
        d.digits+=char(*s);
        d.scale+=point;
    }
    if(d.digits.empty()) return false;
    d.normalize();
    *this=std::move(d);
    return true;
}
bool Decimal::number(double x) {
    if(!std::isfinite(x)) return false;
    std::wostringstream out;
    out<<std::fixed<<std::setprecision(x==0 ? 0 : std::max(0,14-int(std::floor(std::log10(std::abs(x))))))<<x;
    return parse(out.str().c_str()) && trim();
}
bool Decimal::load(const wchar_t* path,bool ignore) {
    FILE* f=path ? _wfopen(path,L"rb") : nullptr;
    if(!f) return false;
    std::wstring s;
    for(int c;(c=fgetc(f))!=EOF;) {
        if(ignore && !(c>='0'&&c<='9') && c!='.' && c!='+' && c!='-') continue;
        if(!c) { fclose(f); return false; }
        s+=wchar_t(c);
    }
    bool ok=!ferror(f);
    fclose(f);
    return ok && parse(s.c_str());
}
bool Decimal::save(const wchar_t* path,bool overwrite) const {
    if(!valid() || !path || !*path) return false;
    FILE* f=nullptr;
    if(overwrite) f=_wfopen(path,L"wb");
    else {
        int fd=_wopen(path,_O_WRONLY|_O_CREAT|_O_EXCL|_O_BINARY,_S_IREAD|_S_IWRITE);
        if(fd<0) return false;
        f=_fdopen(fd,"wb");
        if(!f) _close(fd);
    }
    if(!f) return false;
    auto s=str();
    Digits b(s.begin(),s.end());
    bool ok=fwrite(b.data(),1,b.size(),f)==b.size();
    return fclose(f)==0 && ok;
}
std::wstring Decimal::str() const {
    if(!valid()) return L"NaN";
    std::wstring s(digits.begin(),digits.end());
    if(scale) {
        if(s.size()<=size_t(scale)) s.insert(0,scale+1-s.size(),'0');
        s.insert(s.size()-scale,1,'.');
    }
    if(negative) s.insert(0,1,'-');
    return s;
}
int Decimal::character(int i) const {
    auto s=str();
    return i>0 && size_t(i)<=s.size() ? s[i-1] : 0;
}
long long Decimal::integer() const {
    return std::wcstoll(str().c_str(),nullptr,10);
}
int Decimal::type() const {
    if(!valid()) return 0;
    if(scale) return digits.size()<=7 ? 5 : digits.size()<=15 ? 6 : 0;
    if(digits.size()>19 || (digits.size()==19 && digits>(negative?"9223372036854775808":"9223372036854775807"))) return 0;
    auto v=integer();
    if(v>=0 && v<=255) return 1;
    if(v>=-32768 && v<=32767) return 2;
    return v>=INT32_MIN && v<=INT32_MAX ? 3 : 4;
}
static int cmp(const Digits& a,const Digits& b) {
    return a.size()==b.size() ? (a>b)-(a<b) : a.size()>b.size()?1:-1;
}
static int alignScale(Decimal& a,Decimal& b) {
    int n=std::max(a.scale,b.scale);
    if(!a.zero()) a.digits.append(n-a.scale,'0');
    if(!b.zero()) b.digits.append(n-b.scale,'0');
    return n;
}
double Decimal::compare(const Decimal& other) const {
    if(!valid() || !other.valid()) return std::numeric_limits<double>::quiet_NaN();
    if(negative!=other.negative) return negative?-1:1;
    Decimal a=*this,b=other;
    alignScale(a,b);
    return cmp(a.digits,b.digits)*(negative?-1:1);
}
Decimal Decimal::neg() const {
    if(!valid()) return invalid();
    Decimal a=*this;
    a.negative=!a.negative && !zero();
    return a;
}
// 十进制逐位加减。减法要求被减数的绝对值较大。
static void combine(Digits& a,const Digits& b,int sign) {
    int carry=0;
    for(size_t i=0;i<a.size();++i) {
        char& d=a[a.size()-1-i];
        int n=d-'0'+carry+(i<b.size()?sign*(b[b.size()-1-i]-'0'):0);
        d='0'+(n+10)%10;
        carry=(n>=10)-(n<0);
    }
    if(carry>0) a.insert(0,1,'1');
    strip(a);
}
Decimal Decimal::add(Decimal b) const {
    if(!valid() || !b.valid()) return invalid();
    Decimal a=*this;
    int n=alignScale(a,b);
    if(cmp(a.digits,b.digits)<0) std::swap(a,b);
    combine(a.digits,b.digits,a.negative==b.negative?1:-1);
    a.scale=n;
    a.normalize();
    return a;
}
Decimal Decimal::mul(const Decimal& b) const {
    if(!valid() || !b.valid()) return invalid();
    Decimal r;
    r.digits.assign(digits.size()+b.digits.size(),'0');
    for(int i=int(digits.size())-1;i>=0;--i) {
        int carry=0;
        for(int j=int(b.digits.size())-1;j>=0;--j) {
            int n=(digits[i]-48)*(b.digits[j]-48)+carry+r.digits[i+j+1]-48;
            r.digits[i+j+1]=48+n%10;
            carry=n/10;
        }
        r.digits[i]=48+carry;
    }
    r.negative=negative!=b.negative;
    r.scale=scale+b.scale;
    r.normalize();
    return r;
}
Decimal Decimal::divide(Decimal b,int precision) const {
    if(!valid() || !b.valid()) return invalid();
    if(b.zero() || precision<0 || precision>1000000) return {};
    Decimal a=*this,r;
    alignScale(a,b);
    a.digits.append(precision,'0');
    Digits rem;
    r.digits.clear();
    for(char c:a.digits) {
        rem+=c;
        strip(rem);
        char q='0';
        while(cmp(rem,b.digits)>=0) { combine(rem,b.digits,-1); ++q; }
        r.digits+=q;
    }
    r.scale=precision;
    r.negative=negative!=b.negative;
    r.normalize();
    return r;
}
// 整数指数快速幂。先去掉指数的小数尾零，避免把 3.00 当作非整数。
Decimal Decimal::pow(const Decimal& exp) const {
    if(!valid() || !exp.valid()) return invalid();
    Decimal exponent = exp;
    exponent.trim();
    if(exponent.scale || exponent.digits.size() > 4) return invalid();
    int n = int(exponent.integer());
    if(n < -4096 || n > 4096 || (n < 0 && zero())) return invalid();
    int e = std::abs(n);
    if(e && scale > std::numeric_limits<int>::max() / e) return invalid();
    Decimal base = *this, result;
    result.digits = "1";
    result.scale = 0;
    result.negative = false;
    while(e) {
        if(e & 1) result = result.mul(base);
        e >>= 1;
        if(e) base = base.mul(base);
    }
    if(n >= 0) return result;
    Decimal one;
    one.digits = "1";
    one.scale = 0;
    one.negative = false;
    // 固定截到 2000 位会把 10^-2001 这样的非零结果截成零。
    auto places = (long long)result.digits.size() - result.scale + 16;
    if(places > 1000000) return invalid(); // divide 的精度上限
    int precision = std::max(32, int(places));
    return one.divide(result, precision);
}
Decimal Decimal::trunc(int n) const {
    if(!valid()) return invalid();
    Decimal d=*this;
    if(n>=scale) return d;
    long long lost=(long long)scale-n;
    if(lost>=(long long)digits.size()) return {};
    d.digits.resize(digits.size()-lost);
    if(n<0) d.digits.append(-n,'0');
    d.scale=std::max(n,0);
    return d;
}
Decimal Decimal::rounded(int n) const {
    if(!valid()) return invalid();
    if(n>=scale) return *this;
    long long cut=(long long)digits.size()-scale+n;
    if(cut<0) return {};
    Decimal r=trunc(n);
    if(digits[cut]<'5') return r;
    Decimal unit;
    unit.digits="1";
    unit.scale=std::max(n,0);
    unit.negative=negative;
    if(n<0) unit.digits.append(-n,'0');
    return r.add(unit);
}
bool Decimal::trim() {
    if(!valid()) return false;
    if(zero()) scale=0;
    while(scale && digits.back()=='0') { digits.pop_back(); --scale; }
    return true;
}
Decimal Decimal::trig(int kind,int precision) const {
    if(!valid()) return invalid();
    long double x=std::wcstold(trunc().str().c_str(),nullptr);
    long double y=kind==105 ? std::sin(x) : kind==106 ? std::cos(x) : kind==107 ? std::tan(x) : 1/std::tan(x);
    Decimal r;
    if(!std::isfinite(y)) return r;
    std::wostringstream out;
    out<<std::fixed<<std::setprecision(std::clamp(precision,0,18))<<y;
    r.parse(out.str().c_str());
    return r;
}
}
