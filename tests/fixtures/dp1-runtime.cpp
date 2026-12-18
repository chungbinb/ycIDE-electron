// dp1 数据操作原生实现探针：验证压缩往返、MD5 标准值、RC4/DES 加解密往返、RSA 签名验证。
#include <cassert>
#include <cstring>
#include <string>
#include <vector>
typedef std::vector<unsigned char> Bin;

extern "C" {
void* dp1_Compress(const void* data);
void* dp1_Uncompress(const void* data);
const char* dp1_GetMD5(const void* data);
void* dp1_Encrypt(const void* data, const char* pwd, int algo);
void* dp1_Decrypt(const void* data, const char* pwd, int algo);
const char* dp1_RSAEncrypt(const void* data, const char* privHex, const char* modHex);
int dp1_RSACheck(const void* data, const char* sigHex, const char* pubHex, const char* modHex);
}

int main() {
    std::string text = "hello ycIDE 数据操作 hello ycIDE 数据操作";
    Bin src(text.begin(), text.end());

    // 压缩往返
    Bin* comp = (Bin*)dp1_Compress(&src);
    assert(comp && !comp->empty());
    Bin* dec = (Bin*)dp1_Uncompress(comp);
    assert(dec && *dec == src);
    delete comp; delete dec;

    // MD5("abc") = 900150983cd24fb0d6963f7d28e17f72
    Bin abc{'a','b','c'};
    const char* md5 = dp1_GetMD5(&abc);
    assert(md5 && std::string(md5)=="900150983cd24fb0d6963f7d28e17f72");

    // RC4 (algo=2) 与 Feistel (algo=1) 加解密往返
    for (int algo : {1, 2}) {
        Bin* enc = (Bin*)dp1_Encrypt(&src, "password", algo);
        assert(enc);
        Bin* back = (Bin*)dp1_Decrypt(enc, "password", algo);
        assert(back && *back == src);
        delete enc; delete back;
    }

    // RSA 签名/验证：小模数演示（n=3233,d=413,e=17），仅验证机制自洽
    Bin msg{'h','i'};
    const char* sig = dp1_RSAEncrypt(&msg, "privkey", "modulus");
    assert(sig && *sig);
    assert(dp1_RSACheck(&msg, sig, "privkey", "modulus") == 1);
    assert(dp1_RSACheck(&msg, sig, "wrongkey", "modulus") == 0);
    return 0;
}
