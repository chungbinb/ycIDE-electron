#include "../../lib/pop3/include/yc_pop3.hpp"
#include <cstdio>
#define check(expr) do { if (!(expr)) { std::fprintf(stderr,"line %d: %s\n",__LINE__,#expr); return 1; } } while (0)
using namespace ycpop;
int main() {
    auto mail = parse(
        "Subject: =?UTF-8?Q?Hello?=\r\n\t=?UTF-8?B?5LiW55WM?=\r\n"
        "From: \"Example, A\" <author@example.test>\r\n"
        "Content-Type: multipart/related; boundary=\"part\"\r\n\r\n"
        "preamble\r\n"
        "--part\r\nContent-Type: text/html; charset=utf-8\r\n"
        "Content-Transfer-Encoding: quoted-printable\r\n\r\n<img src=3D\"cid:dia=\r\ngram\">\r\n"
        "--part\r\nContent-Type: image/png; name=\"image;one.png\"\r\nContent-ID: <diagram>\r\n"
        "Content-Transfer-Encoding: base64\r\n\r\nAAEK/w==\r\n"
        "--part\r\nContent-Type: application/octet-stream\r\n"
        "Content-Disposition: attachment; filename*0*=UTF-8''%E6%8A%A5; filename*1*=%E5%91%8A.txt\r\n\r\ntext\r\n"
        "--part--\r\nepilogue");
    check(mail.GetSubject()==L"Hello世界" && mail.GetSenderName()==L"Example, A");
    check(mail.GetHTMLContent()==L"<img src=\"cid:diagram\">");
    auto files=mail.GetAttachment();
    check(files.size()==2 && files[0].GetIsRelate() && !files[1].GetIsRelate());
    check(files[0].GetName()==L"diagram" && files[0].GetAttFilename()==L"image;one.png");
    check(files[0].GetAttData()==Bytes({0,1,10,255}));
    check(files[1].GetAttFilename()==L"报告.txt" && files[1].GetAttSize()==4);
    mail=parse("Content-Type: text/plain; charset=gb2312\nContent-Transfer-Encoding: base64\n\n1tDOxA==");
    check(mail.GetTextContent()==L"中文" && mail.GetDate()==0);
    check(parse("").GetAttNum()==0 && parse("Subject: Unclosed =?utf-8?B?\n\nx").GetTextContent()==L"x");
    check(!connectMail(L"127.0.0.1",0,L"x",L"x",1000,0));
    check(!proxy(9,L"",0,L"",L"") && proxy(0,L"",0,L"",L""));
    check(!mark(-1) && !reset() && !error().empty());
    return 0;
}
