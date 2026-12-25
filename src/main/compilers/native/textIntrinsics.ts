export const webViewKey = 'SOFTWARE\\Microsoft\\EdgeUpdate\\ClientState\\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'

// Input (R)CX is the original payload. EAX and EDX delimit a half-open
// byte range. ASCII whitespace can never split a multibyte UTF-8 character.
export function trimRange(emit:(...bytes:number[])=>void,
  mark:(name:symbol)=>void, branch:(name:symbol,condition:number)=>void, mode:()=>void){
  emit(0x31,0xc0,0x8b,0x51,0xfc)
  for(const left of [true,false]){
    const loop=Symbol(),advance=Symbol(),done=Symbol()
    mode()
    emit(left?1:2)
    branch(done,0x84)
    mark(loop)
    emit(0x39,0xd0)
    branch(done,0x83)
    // cmp byte ptr [rcx+rax] or [rcx+rdx-1], value
    const cmp=(value:number)=>left?emit(0x80,0x3c,0x01,value):emit(0x80,0x7c,0x11,0xff,value)
    cmp(32);branch(advance,0x84)
    cmp(9);branch(done,0x82)
    cmp(13);branch(done,0x87)
    mark(advance)
    emit(0xff,left?0xc0:0xca)
    branch(loop,0x85) // if EDX fell to zero the result is empty
    mark(done)
  }
  emit(0x29,0xc2)
}
