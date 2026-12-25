#include "../include/yc_sqlitedb.hpp"
#include <windows.h>
#include <algorithm>
#include <climits>
namespace ycsql_sqlitedb {
using Ptr=void*;
struct API{
    HMODULE dll=LoadLibraryExW(L"winsqlite3.dll",nullptr,LOAD_LIBRARY_SEARCH_SYSTEM32);
    bool ok=true;
    template<class F>F load(const char* name){
        auto p=dll?GetProcAddress(dll,name):nullptr;if(!p)ok=false;return reinterpret_cast<F>(p);
    }
// winsqlite3.h uses SQLITE_APICALL (__stdcall on Windows 10 RS1+).
// Use the same ABI for the stored pointer and GetProcAddress conversion.
#define SQL_FN(ret,n,...) ret (WINAPI *n)(__VA_ARGS__)=load<ret(WINAPI *)(__VA_ARGS__)>("sqlite3_" #n)
    SQL_FN(int,open_v2,const char*,Ptr*,int,const char*);
    SQL_FN(int,close_v2,Ptr);
    SQL_FN(int,exec,Ptr,const char*,Ptr,Ptr,Ptr);
    SQL_FN(int,prepare16_v2,Ptr,const wchar_t*,int,Ptr*,Ptr);
    SQL_FN(int,busy_timeout,Ptr,int);
    SQL_FN(int,errcode,Ptr);
    SQL_FN(const wchar_t*,errmsg16,Ptr);
    SQL_FN(long long,last_insert_rowid,Ptr);
    SQL_FN(int,finalize,Ptr);
    SQL_FN(int,step,Ptr);
    SQL_FN(int,column_count,Ptr);
    SQL_FN(int,column_type,Ptr,int);
    SQL_FN(const wchar_t*,column_name16,Ptr,int);
    SQL_FN(const wchar_t*,column_text16,Ptr,int);
    SQL_FN(const unsigned char*,column_blob,Ptr,int);
    SQL_FN(int,column_bytes,Ptr,int);
    SQL_FN(int,column_bytes16,Ptr,int);
    SQL_FN(int,bind_parameter_count,Ptr);
    SQL_FN(const char*,bind_parameter_name,Ptr,int);
    SQL_FN(int,bind_text16,Ptr,int,const wchar_t*,int,Ptr);
    SQL_FN(int,bind_blob,Ptr,int,const void*,int,Ptr);
    SQL_FN(int,bind_double,Ptr,int,double);
    SQL_FN(int,bind_int64,Ptr,int,long long);
#undef SQL_FN
};
static API api;
static std::string utf(const Text& s){
    std::string t(WideCharToMultiByte(CP_UTF8,0,s.data(),s.size(),nullptr,0,nullptr,nullptr),0);
    WideCharToMultiByte(CP_UTF8,0,s.data(),s.size(),t.data(),t.size(),nullptr,nullptr);return t;
}
static Text wide(const char* s){
    if(!s)return {};
    Text t(MultiByteToWideChar(CP_UTF8,0,s,-1,nullptr,0),0);
    MultiByteToWideChar(CP_UTF8,0,s,-1,t.data(),t.size());if(!t.empty())t.pop_back();return t;
}
Text quote(Text name){
    Text t=L"\"";for(auto c:name){if(c=='"')t+=c;t+=c;}return t+L"\"";
}
struct Connection{
    Ptr handle=nullptr;bool opened=false;
    ~Connection(){if(handle)api.close_v2(handle);}
};
struct Stmt{
    Ptr p=nullptr;
    Stmt(const Database& d,const Text& sql){
        if(d.alive())api.prepare16_v2(d.db->handle,sql.c_str(),-1,&p,nullptr);
    }
    ~Stmt(){if(p)api.finalize(p);}
    bool bind(int i,const Value& v){
        switch(v.kind){
        case 1:return !api.bind_int64(p,i,v.integer());
        case 2:return !api.bind_double(p,i,v.real());
        case 3:return !api.bind_text16(p,i,v.text.c_str(),v.text.size()*2,(Ptr)-1);
        case 4:return !api.bind_blob(p,i,v.bytes.empty()?(const void*)"":v.bytes.data(),v.bytes.size(),(Ptr)-1);
        default:return true;
        }
    }
    Value column(int j){
        Value v;v.kind=api.column_type(p,j);
        if(v.kind==4){
            auto b=api.column_blob(p,j);if(b)v.bytes.assign(b,b+api.column_bytes(p,j));
        }else if(auto t=api.column_text16(p,j))v.text.assign(t,api.column_bytes16(p,j)/2);
        return v;
    }
};
bool Database::alive()const{return db&&db->opened;}
bool Database::open(Text file,bool create){
    if(!api.ok||file.empty()&&!create)return false;
    db=std::make_shared<Connection>();
    db->opened=!api.open_v2(utf(file.empty()?L":memory:":file).c_str(),&db->handle,2|(create?4:0),nullptr);
    return alive();
}
bool Database::close(){if(db)db->opened=false;db.reset();return true;}
bool Database::exec(Text sql){return alive()&&!api.exec(db->handle,utf(sql).c_str(),nullptr,nullptr,nullptr);}
bool Database::timeout(int s){return alive()&&s>=0&&s<=INT_MAX/1000&&!api.busy_timeout(db->handle,1000*s);}
int Database::error(){return db&&db->handle?api.errcode(db->handle):21;}
Text Database::message(){return db&&db->handle?api.errmsg16(db->handle):L"数据库未打开或 Windows SQLite 不可用";}
long long Database::last(){return alive()?api.last_insert_rowid(db->handle):0;}
bool Database::transaction(int k,Text n){
    if(n.empty())return exec(k==0?L"BEGIN":k==1?L"COMMIT":L"ROLLBACK");
    auto id=quote(n);
    return exec(k==0?L"SAVEPOINT "+id:k==1?L"RELEASE "+id:L"ROLLBACK TO "+id+L"; RELEASE "+id);
}
Rows Database::statement(Text sql){Rows r;r.prepare(sql,*this);return r;}
Rows Database::query(Text sql){Rows r;if(r.prepare(sql,*this)&&r.params.empty())r.refresh();return r;}
Rows Database::first(Text table,Text where){
    auto r=query(L"SELECT * FROM "+quote(table)+(where.empty()?Text{}:L" WHERE "+where)+L" LIMIT 1");r.go(0);return r;
}
std::vector<Text> Database::tables(bool t,bool v,bool temp){
    Text filter=L" WHERE name NOT LIKE 'sqlite_%' AND type IN ("+Text(t?L"'table'":L"NULL")+L","+(v?L"'view'":L"NULL")+L")";
    return query(L"SELECT name FROM sqlite_master"+filter+(temp?L" UNION ALL SELECT name FROM sqlite_temp_master"+filter:Text{})).all(false);
}
Text Database::definition(Text table){
    Stmt st(*this,L"SELECT sql FROM sqlite_temp_master WHERE name=?1 COLLATE NOCASE UNION ALL SELECT sql FROM sqlite_master WHERE name=?1 COLLATE NOCASE");
    return st.p&&st.bind(1,table)&&api.step(st.p)==100?st.column(0).text:Text{};
}
bool Database::exists(Text table){return !definition(table).empty();}
bool Database::create(Text n,const Field& f){
    return createFields(n,{f});
}
bool Database::createFields(Text n,const std::vector<Field>& fields){
    if(n.empty()||fields.empty())return false;
    Text sql=L"CREATE TABLE "+quote(n)+L" (";
    for(const auto& f:fields){
    if(f.名称.empty())return false;
    int k=f.类型;Text type=k<0?L"INTEGER PRIMARY KEY AUTOINCREMENT":k==0?L"":k==5||k==6||k==8?L"REAL":k==11?L"BLOB":k>=10?L"TEXT":L"INTEGER";
    if(k==10&&f.最大文本长度>0)type+=L"("+std::to_wstring(f.最大文本长度)+L")";
    sql+=quote(f.名称)+L" "+type+L",";
    }
    sql.back()=L')';
    return exec(sql);
}
bool Rows::prepare(Text text,const Database& d){
    close();database=d;name.clear();sql=text;bindings.clear();params.clear();
    Stmt st(database,sql);if(!st.p)return false;
    for(int i=1;i<=api.bind_parameter_count(st.p);i++)params.push_back(wide(api.bind_parameter_name(st.p,i)));
    return true;
}
bool Rows::table(Text t,const Database& d){
    if(!prepare(L"SELECT rowid,* FROM "+quote(t),d))return false;name=t;return refresh();
}
bool Rows::close(){opened=false;pos=-1;rows.clear();ids.clear();names.clear();return cancel();}
bool Rows::refresh(){
    int old=pos;close();Stmt st(database,sql);if(!st.p)return false;
    for(auto& [i,v]:bindings)if(!st.bind(i+1,v))return false;
    int start=!name.empty(),count=api.column_count(st.p);
    for(int i=start;i<count;i++)names.push_back(api.column_name16(st.p,i));
    int rc;
    while((rc=api.step(st.p))==100){
        if(start)ids.push_back(st.column(0).integer());
        rows.emplace_back();for(int i=start;i<count;i++)rows.back().push_back(st.column(i));
    }
    if(rc!=101){close();return false;}opened=true;pos=std::clamp(old,-1,intCount());return true;
}
bool Rows::go(int i){if(!opened)return false;pos=std::clamp(i,-1,intCount());return pos==i&&pos>=0&&!end();}
int Rows::index(const Value& v,bool param){
    auto& list=param?params:names;
    if(v.kind==3){for(int i=0;i<int(list.size());i++)if(!_wcsicmp(list[i].c_str(),v.text.c_str()))return i;return -1;}
    return v.integer()>0&&v.integer()<=list.size()?int(v.integer())-1:-1;
}
bool Rows::bind(Value i,Value v){int j=index(i,true);if(j<0)return false;bindings[j]=v;return true;}
bool Rows::write(Value i,Value v){int j=index(i);if(!editing||j<0)return false;changes[j]=v;return true;}
Value Rows::get(Value i,Status status){
    int j=index(i);Value v;
    if(j>=0&&changes.count(j))v=changes.at(j);
    else if(j>=0&&opened&&pos>=0&&!end()&&editing!=2)v=rows[pos][j];
    status.set(v.kind!=5);return v;
}
Table Rows::all(bool header){
    Table out;out.columns=columns();if(!rows.empty()&&header)out.insert(out.end(),names.begin(),names.end());
    for(auto& row:rows)for(auto& v:row)out.push_back(v.text);return out;
}
bool Rows::edit(bool add){if(!opened||name.empty()||!add&&(pos<0||end()))return false;cancel();editing=add?2:1;return true;}
bool Rows::erase(){
    if(!opened||name.empty()||pos<0||end())return false;
    return database.exec(L"DELETE FROM "+quote(name)+L" WHERE rowid="+std::to_wstring(ids[pos]))&&refresh();
}
bool Rows::submit(){
    if(!editing||changes.empty())return false;
    Text fields,values;
    for(auto& [j,v]:changes){
        if(!fields.empty()){fields+=L",";values+=L",";}
        fields+=quote(names[j]);if(editing==1)fields+=L"=?";values+=L"?";
    }
    if(editing==1&&(pos<0||end()))return false;
    Text q=editing==2?L"INSERT INTO "+quote(name)+L"("+fields+L") VALUES("+values+L")":
        L"UPDATE "+quote(name)+L" SET "+fields+L" WHERE rowid="+std::to_wstring(ids[pos]);
    Stmt st(database,q);if(!st.p)return false;int i=1;
    for(auto& item:changes)if(!st.bind(i++,item.second))return false;
    if(api.step(st.p)!=101)return false;if(editing==2)pos=intCount();return refresh();
}
bool Rows::find(Text where){
    if(!opened||name.empty())return false;
    auto r=database.query(L"SELECT rowid FROM "+quote(name)+L" WHERE "+where+L" LIMIT 1");
    if(r.rows.empty())return false;
    auto it=std::find(ids.begin(),ids.end(),r.rows[0][0].integer());return it!=ids.end()&&go(int(it-ids.begin()));
}
}
