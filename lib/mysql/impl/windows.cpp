#include "../include/yc_mysql.hpp"
#include <windows.h>
#include <sql.h>
#include <sqlext.h>
#include <oleauto.h>
#include <map>
#include <memory>
namespace ycmy{
struct Column{Text name;int width,type;};
struct Rows{std::vector<Column> cols;std::vector<std::vector<Cell>> data;long long pos=0;};
struct Conn{
    SQLHDBC h=nullptr;Text error;long long affected=0;std::shared_ptr<Rows> rows;
    ~Conn(){if(h){SQLDisconnect(h);SQLFreeHandle(SQL_HANDLE_DBC,h);}}
};
struct Env{
    SQLHENV env=nullptr;Text error,driver;int next=1;
    std::map<int,std::unique_ptr<Conn>> db;
    std::map<int,std::shared_ptr<Rows>> results;
    Env(){
        if(!SQL_SUCCEEDED(SQLAllocHandle(SQL_HANDLE_ENV,nullptr,&env)))return;
        SQLSetEnvAttr(env,SQL_ATTR_ODBC_VERSION,(SQLPOINTER)SQL_OV_ODBC3,0);
        SQLWCHAR desc[512],attr[2048];SQLSMALLINT n,m;
        for(int dir=SQL_FETCH_FIRST;SQL_SUCCEEDED(SQLDriversW(env,dir,desc,512,&n,attr,2048,&m));dir=SQL_FETCH_NEXT){
            Text s((wchar_t*)desc);if(s.find(L"MySQL")!=Text::npos&&s.find(L"Unicode")!=Text::npos)driver=s;
        }
    }
    ~Env(){db.clear();if(env)SQLFreeHandle(SQL_HANDLE_ENV,env);}
};
static thread_local Env state;
static Text diag(int kind,SQLHANDLE h){
    SQLWCHAR code[6]{},msg[2048]{};SQLINTEGER n;SQLSMALLINT len;
    SQLGetDiagRecW(kind,h,1,code,&n,msg,2048,&len);return (wchar_t*)msg;
}
static Text wrap(Text s,wchar_t left,wchar_t right){
    Text r(1,left);for(auto c:s){if(c==right)r+=right;r+=c;}return r+right;
}
Text name(const wchar_t* t){
    Text s=t;if(s.size()>1&&s.front()==96&&s.back()==96)s=s.substr(1,s.size()-2);
    return wrap(s,96,96);
}
static Text quote(Text s){return wrap(s,L'\'',L'\'');}
Text where(const wchar_t* s){return *s?Text(L" WHERE ")+s:L"";}
int connect(const wchar_t* host,const wchar_t* uid,const wchar_t* pwd,const wchar_t* database,int port){
    if(state.driver.empty()){state.error=L"未安装 MySQL Unicode ODBC 驱动";return 0;}
    auto c=std::make_unique<Conn>();
    if(!SQL_SUCCEEDED(SQLAllocHandle(SQL_HANDLE_DBC,state.env,&c->h)))return 0;
    auto esc=[](Text s){return wrap(s,'{','}');};
    Text str=L"DRIVER="+esc(state.driver)+L";SERVER="+esc(host)+L";PORT="+std::to_wstring(port)+L";UID="+esc(uid)+L";PWD="+esc(pwd)+L";CHARSET=utf8mb4;";
    if(*database)str+=L"DATABASE="+esc(database)+L";";
    SQLSetConnectAttrW(c->h,SQL_ATTR_LOGIN_TIMEOUT,(SQLPOINTER)10,0);
    if(!SQL_SUCCEEDED(SQLDriverConnectW(c->h,nullptr,(SQLWCHAR*)str.data(),SQL_NTS,nullptr,0,nullptr,SQL_DRIVER_NOPROMPT))){
        state.error=diag(SQL_HANDLE_DBC,c->h);return 0;
    }
    state.error.clear();int id=state.next++;state.db[id]=std::move(c);return id;
}
bool close(int i){return state.db.erase(i)!=0;}
static int mapped(int t){
    switch(t){
        case SQL_BIT:return 102;case SQL_TINYINT:return 101;case SQL_SMALLINT:return 2;case SQL_INTEGER:return 3;
        case SQL_REAL:return 4;case SQL_DOUBLE:case SQL_FLOAT:return 5;case SQL_BIGINT:return 8;
        case SQL_TYPE_DATE:return 10;case SQL_TYPE_TIME:return 11;case SQL_TYPE_TIMESTAMP:return 12;
        case SQL_BINARY:case SQL_VARBINARY:case SQL_LONGVARBINARY:return 25204;
        case SQL_CHAR:case SQL_WCHAR:return 25403;case SQL_DECIMAL:case SQL_NUMERIC:return 0;default:return 253;
    }
}
struct Statement{SQLHSTMT h=nullptr;~Statement(){if(h)SQLFreeHandle(SQL_HANDLE_STMT,h);}};
bool query(int id,Text sql){
    if(!state.db.count(id))return false;
    auto& c=*state.db[id];c.error.clear();c.rows.reset();c.affected=0;
    Statement st;if(!SQL_SUCCEEDED(SQLAllocHandle(SQL_HANDLE_STMT,c.h,&st.h)))return false;
    auto h=st.h;auto fail=[&](){c.error=diag(SQL_HANDLE_STMT,h);return false;};
    if(!SQL_SUCCEEDED(SQLExecDirectW(h,(SQLWCHAR*)sql.data(),SQL_NTS)))return fail();
    SQLLEN affected=0;SQLRowCount(h,&affected);c.affected=affected;
    SQLSMALLINT n=0;if(!SQL_SUCCEEDED(SQLNumResultCols(h,&n)))return fail();
    if(!n)return true;
    auto r=std::make_shared<Rows>();
    for(int j=1;j<=n;j++){
        SQLWCHAR s[512]{};SQLSMALLINT l,t,dec,opt;SQLULEN size;
        if(!SQL_SUCCEEDED(SQLDescribeColW(h,j,s,512,&l,&t,&size,&dec,&opt)))return fail();
        r->cols.push_back({(wchar_t*)s,int(size),mapped(t)});
    }
    for(;;){
        auto rc=SQLFetch(h);if(rc==SQL_NO_DATA)break;if(!SQL_SUCCEEDED(rc))return fail();
        r->data.emplace_back(n);
        for(int j=1;j<=n;j++){
            bool bin=r->cols[j-1].type==25204;auto& cell=r->data.back()[j-1];
            for(;;){
                SQLLEN len=0;wchar_t block[2048]{};
                auto code=SQLGetData(h,j,bin?SQL_C_BINARY:SQL_C_WCHAR,block,sizeof block,&len);
                if(code==SQL_NO_DATA||len==SQL_NULL_DATA)break;
                if(!SQL_SUCCEEDED(code))return fail();cell.empty=false;
                if(bin){
                    auto p=(unsigned char*)block;auto size=len<0?sizeof block:std::min(sizeof block,size_t(len));
                    cell.bytes.insert(cell.bytes.end(),p,p+size);
                }else cell.text+=block;
                if(code==SQL_SUCCESS||len>=0&&len<(SQLLEN)sizeof block)break;
            }
        }
    }
    c.rows=r;return true;
}
int result(int i){if(!state.db.count(i)||!state.db[i]->rows)return 0;int r=state.next++;state.results[r]=state.db[i]->rows;return r;}
void freeResult(int i){state.results.erase(i);}
static Rows* rows(int i){return state.results.count(i)?state.results[i].get():nullptr;}
long long count(int i){return rows(i)?rows(i)->data.size():0;}
int columns(int i){return rows(i)?rows(i)->cols.size():0;}
bool move(int i,long long n,int k){
    if(!rows(i))return false;
    auto& pos=rows(i)->pos;pos=k==1?pos+1:k==2?count(i)-1:n;
    return pos>=0&&pos<count(i);
}
Text field(int i,int j){return j>=0&&j<columns(i)?rows(i)->cols[j].name:Text{};}
bool index(int i,const wchar_t* name,int& out){
    for(int j=0;j<columns(i);j++)if(!_wcsicmp(field(i,j).c_str(),name)){out=j;return true;}
    out=-1;return false;
}
int width(int i,int j){return j>=0&&j<columns(i)?rows(i)->cols[j].width:0;}
int type(int i,Key k){if(!k.text.empty())index(i,k.text.c_str(),k.i);return k.i>=0&&k.i<columns(i)?rows(i)->cols[k.i].type:-1;}
Cell cell(int i,Key k){
    auto r=rows(i);if(!r||r->pos<0||r->pos>=count(i))return {};
    if(!k.text.empty())index(i,k.text.c_str(),k.i);return k.i>=0&&k.i<columns(i)?r->data[r->pos][k.i]:Cell{};
}
Text details(int h,int k){
    if(k==1)return state.driver;
    if(!state.db.count(h))return k==2?state.error:L"";
    if(k==2)return state.db[h]->error;
    SQLWCHAR s[256]{};SQLGetInfoW(state.db[h]->h,SQL_DBMS_VER,s,sizeof s,nullptr);return (wchar_t*)s;
}
long long affected(int i){return state.db.count(i)?state.db[i]->affected:0;}
int selectRows(int h,const wchar_t* table,const wchar_t* fields,const wchar_t* condition,const wchar_t* order){
    Text q=L"SELECT ";q+=*fields?fields:L"*";q+=L" FROM "+name(table)+where(condition);if(*order)q+=Text(L" ORDER BY ")+order;
    return query(h,q)?result(h):0;
}
bool exists(int i,const wchar_t* sql,const wchar_t* item){
    if(!query(i,sql))return false;
    for(auto& row:state.db[i]->rows->data)if(!row.empty()&&!_wcsicmp(row[0].text.c_str(),item))return true;
    return false;
}
static Text decl(const Field& f){
    static const std::map<int,Text> names={{0,L"DECIMAL"},{101,L"TINYINT"},{102,L"BOOLEAN"},{2,L"SMALLINT"},{3,L"INT"},{4,L"FLOAT"},{5,L"DOUBLE"},{7,L"TIMESTAMP"},{8,L"BIGINT"},{9,L"MEDIUMINT"},{10,L"DATE"},{11,L"TIME"},{12,L"DATETIME"},{13,L"YEAR"},{25201,L"TINYBLOB"},{25202,L"TINYTEXT"},{25203,L"TEXT"},{25204,L"BLOB"},{25205,L"MEDIUMBLOB"},{25206,L"MEDIUMTEXT"},{25207,L"LONGBLOB"},{25208,L"LONGTEXT"},{253,L"VARCHAR"},{25401,L"ENUM"},{25402,L"SET"},{25403,L"CHAR"}};
    if(f.类型==2){
        Text r;if(!f.主键.empty())r=L"PRIMARY KEY ("+f.主键+L")";
        if(!f.索引.empty()){if(!r.empty())r+=L",";r+=L"INDEX ("+f.索引+L")";}return r;
    }
    if(!names.count(f.字段类型))return {};
    Text s=name(f.字段名.c_str())+L" "+names.at(f.字段类型);
    if(!f.附加内容.empty())s+=L"("+f.附加内容+L")";else if(f.字段类型==253)s+=L"(255)";
    if(f.附加类型信息&2)s+=L" UNSIGNED";if(f.附加类型信息&4)s+=L" ZEROFILL";if(f.附加类型信息&8)s+=L" BINARY";
    if(!f.列内容为空)s+=L" NOT NULL";if(!f.列数据默认值.empty())s+=L" DEFAULT "+quote(f.列数据默认值);
    if(f.自增量标记)s+=L" AUTO_INCREMENT";return s;
}
bool create(int h,const wchar_t* t,const std::vector<Field>& fields){
    Text defs;for(auto& f:fields){auto s=decl(f);if(s.empty())return false;if(!defs.empty())defs+=L",";defs+=s;}
    return !defs.empty()&&query(h,L"CREATE TABLE "+name(t)+L" ("+defs+L")");
}
bool alter(int h,const wchar_t* t,const Alter& a,const Field& f,int mode){
    Text q=L"ALTER TABLE "+name(t)+L" ";auto n=name(a.字段名.c_str());
    switch(mode){
    case 1:q+=L"ADD "+decl(f);break;case 2:q+=L"CHANGE "+n+L" "+decl(f);break;case 3:q+=L"DROP COLUMN "+n;break;
    case 4:q+=L"ADD INDEX "+name(a.索引名.c_str())+L" ("+a.字段信息+L")";break;
    case 5:q+=L"DROP INDEX "+name(a.索引名.c_str());break;
    case 6:q+=L"ADD PRIMARY KEY ("+a.主键名+L")";break;case 7:q+=L"DROP PRIMARY KEY";break;default:return false;
    }return query(h,q);
}
bool user(int h,int mode,const wchar_t* user,const wchar_t* host,const wchar_t* password,const wchar_t* db,const wchar_t* table,int mask){
    Text address=*host?host:L"%";
    if(wcspbrk(user,L"\\'")||wcspbrk(address.c_str(),L"\\'")||wcspbrk(password,L"\\'"))return false;
    auto account=quote(user)+L"@"+quote(address);
    if(mode==1)return query(h,L"DROP USER "+account);
    if(mode==2)return query(h,L"SELECT User FROM mysql.user WHERE User="+quote(user)+L" AND Host="+quote(address))&&!state.db[h]->rows->data.empty();
    if(!mode&&!query(h,L"CREATE USER "+account+L" IDENTIFIED BY "+quote(password)))return false;
    auto scope=[](const wchar_t* s){return !*s||!wcscmp(s,L"*")?Text(L"*"):name(s);};
    Text target=scope(db)+L"."+scope(table);Text grants;
    const wchar_t* permissions[]={L"SELECT",L"INSERT",L"UPDATE",L"DELETE",L"INDEX",L"ALTER",L"CREATE",L"DROP",L"REFERENCES",L"RELOAD",L"SHUTDOWN",L"PROCESS",L"FILE"};
    if(mask&8192)grants=L"ALL PRIVILEGES";else for(int i=0;i<13;i++)if(mask&(1<<i)){if(!grants.empty())grants+=L",";grants+=permissions[i];}
    if(grants.empty())return !mode||query(h,L"REVOKE ALL PRIVILEGES ON "+target+L" FROM "+account);
    return query(h,L"GRANT "+grants+L" ON "+target+L" TO "+account);
}
bool blob(int h,const wchar_t* t,const wchar_t* f,const wchar_t* cond,const Bytes& bytes){
    Text hex=L"X'";const wchar_t* digits=L"0123456789ABCDEF";
    for(auto x:bytes){hex+=digits[x>>4];hex+=digits[x&15];}
    return query(h,L"UPDATE "+name(t)+L" SET "+name(f)+L"="+hex+L"'"+where(cond));
}
Text date(double n,int kind){
    SYSTEMTIME t{};if(!VariantTimeToSystemTime(n,&t))return {};
    wchar_t d[32],s[32];swprintf(d,32,L"%04d-%02d-%02d",t.wYear,t.wMonth,t.wDay);swprintf(s,32,L"%02d:%02d:%02d",t.wHour,t.wMinute,t.wSecond);
    return kind==10?Text(d):kind==11?Text(s):Text(d)+L" "+s;
}
}
