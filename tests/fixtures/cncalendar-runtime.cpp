#include "../../lib/cncalendar/include/yc_cncalendar.hpp"
#include <cassert>
int main(){
    using namespace yclunar;
    for(int y=1880;y<=2100;y++){
        int sum=0;
        for(int m=1;m<=12;m++)for(int leap=0;leap<=(m==leapMonth(y));leap++){
            int length=days(y,m,leap);
            assert(length==29||length==30);
            for(int d=1;d<=length;d++){
                auto v=solar(y,m,d,leap);
                auto l=lunar(v);
                assert(l.year==y && l.month==m && l.day==d && l.leap==bool(leap));
                sum++;
            }
        }
        assert(yearDays(y)==sum);
        if(y<2100)assert(solar(y,1,1,false)+sum==solar(y+1,1,1,false));
    }
    assert(format(term(2024,1),L"%y-%m-%d")==L"2024-2-4");
    assert(format(term(2024,22),L"%y-%m-%d")==L"2024-12-21");
    assert(format(solar(2025,1,1,false),L"%y-%m-%d")==L"2025-1-29");
    int i;
    assert(zodiac(term(2024,1)-0.001,&i)==L"兔" && zodiac(term(2024,1),&i)==L"龙");
    assert(element(L"甲子")==L"海中金");
    Control c;
    assert(!c.gregorian(2023,2,29) && c.gregorian(2024,2,29));
    assert(c.add(1) && format(c.date,L"%m-%d")==L"3-1");
}
