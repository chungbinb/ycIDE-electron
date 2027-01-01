#pragma once
#include <array>
#include <string>
#include <vector>
#include <map>
#include <memory>
namespace ycext {
using Text=std::wstring;
struct Item {
    Text label,tip;
    int image=-1,active=-1,value=0,parent=-1,indent=0,check=0,width=50,type=0,state=0;
    bool bold=false,expanded=false,selected=false,right=false;
    std::map<int,Text> extra;
    std::map<int,int> icons;
    void* handle=nullptr;
};
struct ColumnArg {
    const std::vector<long long>* values=nullptr;
    int constant=0;
    ColumnArg(int n):constant(n){}
    ColumnArg(const std::vector<long long>& data):values(&data){}
    int at(size_t i) const {return values?int((*values)[i]):constant;}
};
enum class ListOption {
    View,Border,Alignment,Arrange,Wrap,HideHeader,HeaderButtons,FullRow,Grid,DragHeader,
    Track,Hand,UnderlineCold,UnderlineHot,Editable,Sort,Checks,FlatScroll,Single,AlwaysShow,Count
};
struct ListEvents {
    uintptr_t focus=0,activate=0,column=0,track=0,left=0,right=0,check=0;
};
struct Control {
    void* form=nullptr;
    uintptr_t beginEdit=0,endEdit=0,beforeExpand=0,beforeCollapse=0,selectionChanged=0;
    bool refreshing=false;
    void* window=nullptr;
    int kind=0;
    ListEvents listEvents;
    bool explicitView=false;
    std::vector<unsigned char> headerBytes,stateBytes;
    std::shared_ptr<void> headerImages,stateImages;
    void* defaultChecks=nullptr;
    bool setImages(int slot,std::vector<unsigned char> bytes);
    std::vector<unsigned char> listData(bool columnsOnly) const;
    bool loadListData(const std::vector<unsigned char>& data,bool columnsOnly);
    std::array<int,static_cast<size_t>(ListOption::Count)> options{};
    int listOption(ListOption option,bool write,int value);
    void sortItems();
    std::vector<unsigned char> imageBytes;
    std::shared_ptr<void> imageList;
    std::vector<Item> items,columns;
    int size() const {return int(items.size());}
    int selectedCount() const {return int(selection().size());}
    int cols() const {return int(columns.size());}
    bool valid(int i) const {return i>=0 && i<size();}
    void rememberColumnWidths();
    void refresh(bool rebuildColumns=false);
    void sync();
    void arrange();
    void clear();
    bool erase(int);
    int tree(int,const wchar_t*,int,int,int,bool,int);
    int tree(int,const std::vector<Text>&,ColumnArg,ColumnArg,ColumnArg,ColumnArg,ColumnArg);
    int part(const wchar_t*,int,const wchar_t*,int,int);
    int button(int,int,int,const wchar_t*,const wchar_t*,int);
    int row(int,const wchar_t*,int,int,int,int);
    int column(int,const wchar_t*,int,int,int,bool);
    void dropColumn(int);
    int number(int,int,int=0) const;
    Text text(int,int,int=0) const;
    bool write(int,int,int,int=0);
    bool caption(int,int,const wchar_t*,int=0);
    void action(int,int);
    void checks(int,int,bool);
    int position(int,int) const;
    int find(const wchar_t*,int,bool,int) const;
    int findValue(int,int) const;
    std::vector<long long> selection() const;
    bool child(int i) const;
};
Control& control(void*,int);
inline Control& control(Control& c,int kind){c.kind=kind;return c;}
}
