#include "../../lib/emmedia/include/yc_emmedia.hpp"
#include <fstream>
#include <cassert>
#include <cstring>
int main(){
    ycaudio::Media m;assert(!m.formats()&&m.init()&&m.formats()==32);
    assert(!m.codec(L"invalid")&&m.codec(L"PCM WAV"));
    assert(!m.format(0,100,8)&&m.instrument(128)==L"枪声");
    unsigned char header[]={'R','I','F','F',40,0,0,0,'W','A','V','E','f','m','t',' ',16,0,0,0,
        1,0,1,0,64,31,0,0,64,31,0,0,1,0,8,0,'d','a','t','a',4,0,0,0,0,64,128,255};
    std::ofstream("src.wav",std::ios::binary).write((char*)header,sizeof header);
    assert(m.convert(L"src.wav",L"dst.wav",11));
    std::ifstream file("dst.wav",std::ios::binary);unsigned char b[76]{};
    assert(file.read((char*)b,sizeof b));
    assert(b[22]==2&&b[34]==16&&b[40]==32&&b[45]==128&&b[47]==128&&b[49]==160);
    assert(!m.convert(L"src.wav",L"dst.wav",32));
}
