#pragma once
#include <sqlext.h>
#include <map>
#include <memory>

// A 32-bit .ec integer identifies a handle in this thread. Only ODBC sees the
// native SQLHANDLE, SQLLEN and SQLULEN widths or pointers to bound buffers.
namespace yc_ec_db {
using namespace ycbridge;
struct Binding { Bytes value; SQLLEN size=0; };
struct Statement {
    SQLHSTMT handle=SQL_NULL_HSTMT;
    std::map<int,std::unique_ptr<Binding>> bindings;
    ~Statement(){if(handle)SQLFreeHandle(SQL_HANDLE_STMT,handle);}
};
struct Connection {
    SQLHENV env=SQL_NULL_HENV;
    SQLHDBC handle=SQL_NULL_HDBC;
    bool connected=false;
    SQLUINTEGER timeout=0;
    std::map<int,Statement> statements;
    ~Connection(){
        statements.clear();
        if(connected)SQLDisconnect(handle);
        if(handle)SQLFreeHandle(SQL_HANDLE_DBC,handle);
        if(env)SQLFreeHandle(SQL_HANDLE_ENV,env);
    }
    bool init(){
        return SQL_SUCCEEDED(SQLAllocHandle(SQL_HANDLE_ENV,SQL_NULL_HANDLE,&env))&&
            SQL_SUCCEEDED(SQLSetEnvAttr(env,SQL_ATTR_ODBC_VERSION,(SQLPOINTER)SQL_OV_ODBC3,0))&&
            SQL_SUCCEEDED(SQLAllocHandle(SQL_HANDLE_DBC,env,&handle));
    }
};
inline thread_local std::map<int,Connection> connections;
inline int next(){
    static thread_local int last=0;
    if(last==INT_MAX)return 0;
    return ++last;
}
inline Word empty(Frame& f,int op){
    if(op==12226||op==12227||op==12235)return f.text(L"");
    if(op==12228)return f.bin({});
    if(op==12230||op==12231)return f.numeric(0.0);
    return 0;
}
inline Word read(Frame& f,int op,SQLHSTMT statement,SQLUSMALLINT column){
    SQLLEN length=0;
    if(op>=12229){
        SQLINTEGER n=0;float single=0;double real=0;
        SQLSMALLINT type=op==12229?SQL_C_SLONG:op==12230?SQL_C_FLOAT:SQL_C_DOUBLE;
        void* dest=op==12229?(void*)&n:op==12230?(void*)&single:(void*)&real;
        SQLRETURN rc=SQLGetData(statement,column,type,dest,op==12231?8:4,&length);
        if(!SQL_SUCCEEDED(rc)||length==SQL_NULL_DATA)return empty(f,op);
        return op==12229?Word(n):f.numeric(op==12230?double(single):real);
    }
    const bool binary=op==12228;
    alignas(wchar_t) unsigned char block[8192];
    size_t capacity=sizeof(block)-(binary?0:sizeof(wchar_t));
    Bytes data;
    for(;;){
        SQLRETURN rc=SQLGetData(statement,column,binary?SQL_C_BINARY:SQL_C_WCHAR,block,sizeof(block),&length);
        if(rc==SQL_NO_DATA)break;
        if(!SQL_SUCCEEDED(rc)||length==SQL_NULL_DATA)return empty(f,op);
        // Drivers may not report a total for streaming columns until the last chunk.
        if(length<0&&(length!=SQL_NO_TOTAL||rc!=SQL_SUCCESS_WITH_INFO))return empty(f,op);
        size_t take=length<0||size_t(length)>capacity?capacity:size_t(length);
        if(data.size()+take>size_t(INT_MAX))return empty(f,op);
        data.insert(data.end(),block,block+take);
        if(rc!=SQL_SUCCESS_WITH_INFO||(length>=0&&size_t(length)<=capacity))break;
    }
    if(binary)return f.bin(data);
    if(data.size()%sizeof(wchar_t))return f.text(L"");
    Text text(data.size()/sizeof(wchar_t),0);
    if(!data.empty())memcpy(text.data(),data.data(),data.size());
    return f.text(text);
}
inline Word call(Frame& f,int op){
    if(op==12220){
        int id=next();
        if(!id)return 0;
        if(connections[id].init())return id;
        connections.erase(id);
        return 0;
    }
    auto current=connections.find(int(f.raw(0)));
    if(current==connections.end())return empty(f,op);
    auto& db=current->second;
    if(op==12221){
        auto value=wide((void*)f.raw(1));
        if(value.empty()||value.size()>SHRT_MAX||db.connected)return 0;
        db.connected=SQL_SUCCEEDED(SQLDriverConnectW(db.handle,nullptr,(SQLWCHAR*)value.data(),SQL_NTS,nullptr,0,nullptr,SQL_DRIVER_NOPROMPT));
        return db.connected;
    }
    if(op==12222){
        db.statements.clear();
        bool closed=db.connected&&SQL_SUCCEEDED(SQLDisconnect(db.handle));
        if(closed)db.connected=false;
        connections.erase(current);
        return closed;
    }
    if(op==12232){
        int seconds=int(f.raw(1));
        if(f.raw(2)){
            if(seconds<0||!SQL_SUCCEEDED(SQLSetConnectAttrW(db.handle,SQL_ATTR_CONNECTION_TIMEOUT,(SQLPOINTER)UINT_PTR(seconds),0)))return 0;
            db.timeout=seconds;
            return 1;
        }
        SQLUINTEGER value=0;
        if(SQL_SUCCEEDED(SQLGetConnectAttrW(db.handle,SQL_ATTR_CONNECTION_TIMEOUT,&value,sizeof(value),nullptr)))db.timeout=value;
        return db.timeout;
    }
    if(op==12235||op==12236){
        SQLWCHAR state[6]{},message[SQL_MAX_MESSAGE_LENGTH+1]{};
        SQLINTEGER err=0;
        if(!SQL_SUCCEEDED(SQLGetDiagRecW(SQL_HANDLE_DBC,db.handle,1,state,&err,message,SQL_MAX_MESSAGE_LENGTH+1,nullptr)))return empty(f,op);
        if(op==12236)return Word(err);
        return f.text(f.raw(1)?(wchar_t*)message:(wchar_t*)state);
    }
    if(!db.connected)return empty(f,op);
    if(op==12234){
        int action=int(f.raw(1));
        if(action&& !SQL_SUCCEEDED(SQLEndTran(SQL_HANDLE_DBC,db.handle,action==1?SQL_ROLLBACK:SQL_COMMIT)))return 0;
        return SQL_SUCCEEDED(SQLSetConnectAttrW(db.handle,SQL_ATTR_AUTOCOMMIT,(SQLPOINTER)UINT_PTR(action?SQL_AUTOCOMMIT_ON:SQL_AUTOCOMMIT_OFF),0));
    }
    if(op==12223){
        auto sql=wide((void*)f.raw(1));
        int id=next();
        if(!id||sql.empty())return 0;
        auto& stmt=db.statements[id];
        if(SQL_SUCCEEDED(SQLAllocHandle(SQL_HANDLE_STMT,db.handle,&stmt.handle))){
            SQLSetStmtAttrW(stmt.handle,SQL_ATTR_CURSOR_TYPE,(SQLPOINTER)UINT_PTR(f.raw(2)),0);
            SQLRETURN rc=f.raw(3)?SQLPrepareW(stmt.handle,(SQLWCHAR*)sql.data(),SQL_NTS):
                SQLExecDirectW(stmt.handle,(SQLWCHAR*)sql.data(),SQL_NTS);
            if(SQL_SUCCEEDED(rc))return id;
        }
        db.statements.erase(id);
        return 0;
    }
    auto it=db.statements.find(int(f.raw(1)));
    if(it==db.statements.end())return empty(f,op);
    auto s=it->second.handle;
    if(op==12224){
        int action=int(f.raw(2));
        if(!action){db.statements.erase(it);return 1;}
        if(action==6)return SQL_SUCCEEDED(SQLExecute(s));
        if(action<1||action>5)return 0;
        return SQL_SUCCEEDED(SQLFetchScroll(s,SQLSMALLINT(action),SQLLEN(int(f.raw(3)))));
    }
    if(op==12233){
        int index=int(f.raw(2));
        if(index<1||index>USHRT_MAX)return 0;
        auto bound=std::make_unique<Binding>();
        bound->value=bytes(f.raw(3));
        bound->size=SQLLEN(bound->value.size());
        if(!bound->size)bound->value.push_back(0);
        if(!SQL_SUCCEEDED(SQLBindParameter(s,SQLUSMALLINT(index),SQL_PARAM_INPUT,SQL_C_BINARY,SQL_LONGVARBINARY,
            bound->value.size(),0,bound->value.data(),bound->size,&bound->size)))return 0;
        it->second.bindings[index]=std::move(bound);
        return 1;
    }
    int index=int(f.raw(2));
    if(index<0||index>=SHRT_MAX)return empty(f,op);
    auto column=SQLUSMALLINT(index+1);
    if(op>=12227&&op<=12231)return read(f,op,s,column);
    int kind=op==12225?int(f.raw(3)):-1;
    if(kind==0){
        SQLSMALLINT count=0;
        return SQL_SUCCEEDED(SQLNumResultCols(s,&count))?Word(count):0;
    }
    if(kind==4){
        SQLLEN rows=0;
        return SQL_SUCCEEDED(SQLRowCount(s,&rows))?Word(rows):0;
    }
    SQLWCHAR name[1024]{};
    SQLSMALLINT type=0,nullable=0;
    SQLULEN size=0;
    if(!SQL_SUCCEEDED(SQLDescribeColW(s,column,name,1024,nullptr,&type,&size,nullptr,&nullable)))return empty(f,op);
    if(op==12226)return f.text((wchar_t*)name);
    if(kind==1)return Word(type);
    if(kind==2)return Word(size);
    return nullable!=SQL_NO_NULLS;
}
}
