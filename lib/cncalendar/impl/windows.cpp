#include "../include/yc_cncalendar.hpp"
#include <windows.h>
#include <commctrl.h>
#include <oleauto.h>
#include <cmath>
#include <map>
namespace yclunar {
struct Year {int first,leap,mask;};
static const Year table[]={
#include "years.inc"
};
static bool valid(int y){return y>=1880 && y<=2100;}
static int daysAt(Year info,int i){return 29+((info.mask>>i)&1);}
int leapMonth(int y){return valid(y)?table[y-1880].leap:-1;}
int yearDays(int y){
    if(!valid(y)) return -1;
    auto info=table[y-1880];int total=0;
    for(int i=0;i<12+(info.leap!=0);i++) total+=daysAt(info,i);
    return total;
}
static int idx(Year info,int m,bool leap){return m-1+(info.leap && (m>info.leap || (m==info.leap && leap)));}
int days(int y,int m,bool leap){
    if(!valid(y)||m<1||m>12)return -1;
    auto info=table[y-1880];return daysAt(info,idx(info,m,leap));
}
double solar(int y,int m,int d,bool leap){
    if(d<1 || d>days(y,m,leap))return -100000;
    auto info=table[y-1880];int v=info.first+d-1;
    for(int i=0;i<idx(info,m,leap);i++) v+=daysAt(info,i);
    return v;
}
Lunar lunar(double value){
    if(!std::isfinite(value)||value<table[0].first || value>=table[220].first+yearDays(2100))return {};
    int y=2100;
    while(y>1880 && table[y-1880].first>int(value)) --y;
    Year info=table[y-1880];int offset=int(value)-info.first,i=0;
    while(offset>=daysAt(info,i)) {offset-=daysAt(info,i);++i;}
    return {y,i+1-(info.leap && i>=info.leap),offset+1,info.leap!=0 && i==info.leap};
}
static double greg(int y,int m,int d) {
    SYSTEMTIME t{}; t.wYear=y;t.wMonth=m;t.wDay=d;
    double v=0;
    if(y<1800||y>2200||m<1||m>12||d<1||d>31||!SystemTimeToVariantTime(&t,&v)) return -100000;
    SYSTEMTIME back{};
    if(!VariantTimeToSystemTime(v,&back)||back.wDay!=d) return -100000;
    return v;
}
static int mod(int x,int n){return (x%n+n)%n;}
Text stems(int a,int b){
    Text s;
    if(a>=1&&a<=10)s+=L"甲乙丙丁戊己庚辛壬癸"[a-1];
    if(b>=1&&b<=12)s+=L"子丑寅卯辰巳午未申酉戌亥"[b-1];
    return s;
}
Text cycle(int i){return i<1||i>60?L"":stems((i-1)%10+1,(i-1)%12+1);}
Text animal(int y,int* n){
    int i=mod(y-4,12);
    if(n)*n=i+1;
    return Text(1,L"鼠牛虎兔龙蛇马羊猴鸡狗猪"[i]);
}
Text element(const wchar_t* s){
    static const wchar_t* names[]={L"海中金",L"炉中火",L"大林木",L"路旁土",L"剑锋金",L"山头火",L"涧下水",L"城头土",L"白蜡金",L"杨柳木",L"泉中水",L"屋上土",L"霹雳火",L"松柏木",L"长流水",L"沙中金",L"山下火",L"平地木",L"壁上土",L"金箔金",L"覆灯火",L"天河水",L"大驿土",L"钗钏金",L"桑柘木",L"大溪水",L"沙中土",L"天上火",L"石榴木",L"大海水"};
    for(int i=1;s && i<=60;i++) if(cycle(i)==s)return names[(i-1)/2];
    return {};
}
// 以视太阳黄经求根，先用 UTC 儒略日近似，再折算为北京时间。
double term(int y,int i){
    if(y<1879||y>2101||i<1||i>24)return 0;
    double t=greg(y,1,1)+34+(i<=22?i-1:i-25)*365.2422/24;
    double target=315+15*(i-1);
    for(int j=0;j<6;j++){
        double T=(t-36526.5+0.0008)/36525;
        double L=280.46646+T*(36000.76983+0.0003032*T);
        constexpr double rad=0.017453292519943295;
        double m=(357.52911+T*(35999.05029-0.0001537*T))*rad;
        double longitude=L+(1.914602-T*(0.004817+0.000014*T))*sin(m)
            +(0.019993-0.000101*T)*sin(2*m)+0.000289*sin(3*m)
            -0.00569-0.00478*sin((125.04-1934.136*T)*rad);
        t-=std::remainder(longitude-target,360.)/0.98564736;
    }
    double day=std::round((t+8./24)*86400)/86400;
    return day<0?2*std::floor(day)-day:day;
}
static double linear(double v){return v<0?2*std::trunc(v)-v:v;}
Text festival(int y,int m,int d,bool leap,int* n){
    static const wchar_t* names[]={L"立春",L"雨水",L"惊蛰",L"春分",L"清明",L"谷雨",L"立夏",L"小满",L"芒种",L"夏至",L"小暑",L"大暑",L"立秋",L"处暑",L"白露",L"秋分",L"寒露",L"霜降",L"立冬",L"小雪",L"大雪",L"冬至",L"小寒",L"大寒"};
    double v=solar(y,m,d,leap);SYSTEMTIME st{};
    if(n)*n=-1;
    if(v< -10000 || !VariantTimeToSystemTime(v,&st))return {};
    for(int i=1;i<=24;i++) if(int(term(st.wYear,i))==int(v)){if(n)*n=i;return names[i-1];}
    if(n)*n=0;
    return {};
}
static int pillarYear(double v){
    SYSTEMTIME t{};
    if(!VariantTimeToSystemTime(v,&t)||!valid(t.wYear))return 0;
    return t.wYear-(linear(v)<linear(term(t.wYear,1)));
}
Text zodiac(double v,int* index){int y=pillarYear(v);return y?animal(y,index):Text();}
bool pillars(double v,int* year,int* month,int* day,int* hour){
    int y=pillarYear(v);if(!y)return false;
    int m=0;
    for(int i=1;i<12;i++)if(linear(v)>=linear(term(y+(i==11),2*i+1)))m=i;
    int d=mod(int(v)-36532,60);
    int h=int(std::round(std::abs(v-int(v))*86400)) /3600;
    if(year)*year=mod(y-4,60)+1;
    if(month)*month=mod(12*(y-1984)+2+m,60)+1;
    if(day)*day=d+1;
    if(hour)*hour=mod(d*12+(h+1)/2,60)+1;
    return true;
}
bool labels(double v,Text* y,Text* m,Text* d,Text* h){
    int a,b,c,e;if(!pillars(v,&a,&b,&c,&e))return false;
    if(y)*y=cycle(a);if(m)*m=cycle(b);if(d)*d=cycle(c);if(h)*h=cycle(e);
    return true;
}
Text format(double v,const wchar_t* fmt){
    Lunar l=lunar(v);SYSTEMTIME t{};
    if(!l.year||!VariantTimeToSystemTime(v,&t))return {};
    if(!fmt||!*fmt)fmt=L"%Y年(%S)%M%D %y-%m-%d";
    Text result;
    for(;*fmt;fmt++){
        if(*fmt!='%'||!fmt[1]){result+=*fmt;continue;}
        switch(*++fmt){
        case 'Y':result+=cycle(mod(l.year-4,60)+1);break;
        case 'S':result+=animal(l.year,nullptr);break;
        case 'M':if(l.leap)result+=L"闰";result+=L"正二三四五六七八九十冬腊"[l.month-1];result+=L"月";break;
        case 'D':
            if(l.day==20||l.day==30)result+=l.day==20?L"二十":L"三十";
            else {result+=L"初十廿"[(l.day-1)/10];result+=L"一二三四五六七八九十"[(l.day-1)%10];}
            break;
        case 'y':result+=std::to_wstring(t.wYear);break;
        case 'm':result+=std::to_wstring(t.wMonth);break;
        case 'd':result+=std::to_wstring(t.wDay);break;
        default:result+=*fmt;
        }
    }
    return result;
}
static LRESULT CALLBACK hideHeader(HWND h,UINT msg,WPARAM w,LPARAM p,UINT_PTR key,DWORD_PTR){
    auto result=DefSubclassProc(h,msg,w,p);
    if(msg==WM_PAINT || msg==WM_PRINTCLIENT){
        MCGRIDINFO info{};
        info.cbSize=sizeof info; info.dwPart=MCGIP_CALENDARHEADER; info.dwFlags=MCGIF_RECT;
        if(SendMessageW(h,MCM_GETCALENDARGRIDINFO,0,(LPARAM)&info)){
            auto dc=msg==WM_PAINT?GetDC(h):(HDC)w;
            FillRect(dc,&info.rc,GetSysColorBrush(COLOR_WINDOW));
            if(msg==WM_PAINT)ReleaseDC(h,dc);
        }
    }
    if(msg==WM_NCDESTROY)RemoveWindowSubclass(h,hideHeader,key);
    return result;
}
void Control::showHeader(bool visible){
    header=visible;
    auto h=(HWND)hwnd;
    if(!h)return;
    if(visible)RemoveWindowSubclass(h,hideHeader,1);
    else SetWindowSubclass(h,hideHeader,1,0);
    InvalidateRect(h,nullptr,TRUE);
}
Control::Control(){SYSTEMTIME t;GetLocalTime(&t);date=greg(t.wYear,t.wMonth,t.wDay);}
Control& control(void* handle){
    static thread_local std::map<void*,Control> controls;
    auto& c=controls[handle];c.hwnd=handle;return c;
}
static bool monthView(HWND w){wchar_t cls[64]{};GetClassNameW(w,cls,64);return !_wcsicmp(cls,L"SysMonthCal32");}
bool Control::set(double v){
    SYSTEMTIME t{};if(!lunar(v).year||!VariantTimeToSystemTime(v,&t))return false;
    HWND w=(HWND)hwnd;
    if(w&&!SendMessageW(w,monthView(w)?MCM_SETCURSEL:DTM_SETSYSTEMTIME,GDT_VALID,(LPARAM)&t))return false;
    date=v;return true;
}
bool Control::gregorian(int y,int m,int d){return set(greg(y,m,d));}
bool Control::add(int n){
    SYSTEMTIME t{};HWND w=(HWND)hwnd;
    if(w && SendMessageW(w,monthView(w)?MCM_GETCURSEL:DTM_GETSYSTEMTIME,0,(LPARAM)&t)==(monthView(w)?TRUE:GDT_VALID))
        date=greg(t.wYear,t.wMonth,t.wDay);
    return set(date+n);
}
void Control::popup(bool show){
    HWND w=(HWND)hwnd;if(!w)return;
    if(show){if(!SendMessageW(w,DTM_GETMONTHCAL,0,0))SendMessageW(w,WM_KEYDOWN,VK_F4,0);}
    else SendMessageW(w,DTM_FIRST+13,0,0);
}
}

extern "C" void cncalendar_register_window_units(HINSTANCE) {
    INITCOMMONCONTROLSEX c{sizeof(c),ICC_DATE_CLASSES};
    InitCommonControlsEx(&c);
}
