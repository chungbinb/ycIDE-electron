import type { NativeSlot, NativeStatement, NativeValue } from './ir'
import type { Emitter } from './x86Reduction'
import { localInt } from './scalarOptimization'

type Loop = Extract<NativeStatement, {kind:'for'}>
type Code = Pick<Emitter,'x86'|'emit'|'int32'|'variableOperand'|'mark'|'relative'>
type Plan = {base:NativeSlot; bytes:boolean; acc?:NativeSlot; value?:NativeValue}

function direct(s:NativeSlot) {
  return s.storage==='local' && !s.indirect && !s.addressedBuffer
}
function fixedField(a:NativeSlot,b:NativeSlot) {
  return direct(a) && a.slot===b.slot && a.length===b.length &&
    a.type==='int' && (a.integerBytes??4)===4
}
function reads(v:NativeValue, s:NativeSlot) {
  return v.kind==='load' && localInt(v.source) && v.source.slot===s.slot
}
function plan(body:NativeStatement, index:NativeSlot, count:number): Plan | undefined {
  const fixed = (s:NativeSlot) => direct(s) && s.type==='int' && (s.integerBytes??4)===4 &&
    !!s.length && s.length>=count
  const buffer = (s:NativeSlot) => direct(s) && s.type==='bytes' && s.length===undefined
  if (body.kind==='storeElement' && fixed(body.target.array) && reads(body.target.index,index))
    return {base:body.target.array,bytes:false,value:body.value}
  if (body.kind!=='store') return
  const {target,value}=body
  if (buffer(target) && value.kind==='runtime' && value.operation==='setByte' && !value.scan &&
      value.args.length===3 && reads(value.args[1].value,index)) {
    const src=value.args[0].value
    if (src.kind==='load' && buffer(src.source) && src.source.slot===target.slot)
      return {base:target,bytes:true,value:value.args[2].value}
  }
  if (!localInt(target) || target.slot===index.slot || value.kind!=='binary' || value.operator!=='+') return
  const rhs=reads(value.left,target)?value.right:reads(value.right,target)?value.left:undefined
  if (rhs?.kind==='element' && fixed(rhs.target.array) && reads(rhs.target.index,index))
    return {base:rhs.target.array,bytes:false,acc:target}
  if (rhs?.kind==='runtime' && rhs.operation==='byteAt' && !rhs.scan && rhs.args.length===2 &&
      reads(rhs.args[1].value,index)) {
    const src=rhs.args[0].value
    if (src.kind==='load' && buffer(src.source)) return {base:src.source,bytes:true,acc:target}
  }
}

// A unit-stride loop can write a constant or (index + invariant) & mask.
// Only the low byte matters for a byte store, including negative offsets.
function series(v:NativeValue,index:NativeSlot) {
  let mask=-1
  if (v.kind==='runtime' && !v.scan && v.operation==='bitAnd' && v.args.length===2 &&
      v.args[1].value.kind==='literal') {
    mask=v.args[1].value.value
    if (!Number.isInteger(mask)) return
    v=v.args[0].value
  }
  let ramp=reads(v,index)
  if (v.kind==='binary' && v.operator==='+') {
    if (reads(v.left,index)) v=v.right
    else if (reads(v.right,index)) v=v.left
    else return
    ramp=true
  } else if (ramp) return {ramp,mask,bias:0}
  if (v.kind==='literal' && Number.isInteger(v.value)) return {ramp,mask,bias:v.value}
  if (v.kind==='load' && localInt(v.source) && !reads(v,index)) return {ramp,mask,bias:v.source}
}

// SSE2; EDX/RDX holds the base, ECX the byte offset. XMM0 is the running
// series/sum. No calls or stack adjustments inside the vector path.
export function emitLinearLoop(s:Loop,e:Code,slowPath:()=>void) {
  if (!s.record || !localInt(s.record) || s.body.length!==1 ||
      s.start.kind!=='literal' || s.start.value!==1 || s.step.kind!=='literal' || s.step.value!==1 ||
      s.limit.kind!=='literal' || !Number.isInteger(s.limit.value) ||
      s.limit.value<16 || s.limit.value>0x1fffffff) return false
  const n=s.limit.value, p=plan(s.body[0],s.record,n)
  if (!p) return false
  // A[i] = A[i] + i - k. Fixed local integer fields have disjoint
  // storage and a proven range, so load and store through one vector address.
  const v=p.value
  const delta=!p.bytes && v?.kind==='binary' && v.operator==='-' &&
    v.left.kind==='binary' && v.left.operator==='+' && reads(v.left.right,s.record) &&
    v.left.left.kind==='element' && fixedField(v.left.left.target.array,p.base) &&
    reads(v.left.left.target.index,s.record) && v.right.kind==='load' &&
    localInt(v.right.source) && !reads(v.right,s.record) ? v.right.source : undefined
  const seq=delta ? {ramp:true,mask:-1,bias:delta} : p.value && series(p.value,s.record)
  if (!seq && !p.acc) return false
  const {emit,int32,variableOperand:mem,relative,mark}=e
  const {base,bytes,acc}=p
  const slow=Symbol(),done=Symbol(),head=Symbol()
  const width=bytes?1:4, size=n*width, stop=size-(size%16)
  const imm=(x:number)=>{emit(0xb8);int32(x)}
  const movd=(r:number)=>emit(0x66,0x0f,0x6e,0xc0+8*r)
  function splat(r:number,x:number){
    imm(bytes?(x&255)*0x01010101:x)
    movd(r)
    emit(0x66,0x0f,0x70,0xc0+9*r,0)
  }
  mem(base,bytes?0x8b:0x8d)
  if(bytes){
    if(!e.x86)emit(0x48)
    emit(0x85,0xc0)
    relative(slow,0x0f,0x84)
    emit(0x81,0x78,0xfc);int32(n)
    relative(slow,0x0f,0x8c)
    if(seq){
      // No retained argument here. Shared and literal buffers require COW.
      emit(0x83,0x78,0xf8,1)
      relative(slow,0x0f,0x85)
    }
  }
  if(!e.x86)emit(0x48)
  emit(0x89,0xc2)
  const masked=seq && (bytes?(seq.mask&255)!==255:seq.mask!==-1)
  if(seq){
    if(typeof seq.bias==='number')imm(seq.bias)
    else mem(seq.bias,0x8b)
    if(delta)emit(0xf7,0xd8) // neg eax
    if(seq.ramp)emit(0xff,0xc0)
    movd(0)
    if(bytes)emit(0x66,0x0f,0x60,0xc0,0x66,0x0f,0x61,0xc0)
    emit(0x66,0x0f,0x70,0xc0,0)
    if(seq.ramp){
      // Construct the lane offsets 0..15 (bytes) or 0..3 (dwords).
      imm(0x03020100);movd(1)
      if(bytes){
        imm(0x07060504);movd(2)
        emit(0x66,0x0f,0x62,0xca)
        imm(0x0b0a0908);movd(2)
        imm(0x0f0e0d0c);movd(3)
        emit(0x66,0x0f,0x62,0xd3,0x66,0x0f,0x6c,0xca)
      }else{
        emit(0x66,0x0f,0xef,0xd2,0x66,0x0f,0x60,0xca,0x66,0x0f,0x61,0xca)
      }
      emit(0x66,0x0f,bytes?0xfc:0xfe,0xc1)
      splat(1,16/width)
    }
    if(masked)splat(2,seq.mask)
  }else{
    emit(0x66,0x0f,0xef,0xc0)
    if(bytes)emit(0x66,0x0f,0xef,0xd2)
  }
  emit(0x31,0xc9)
  // Use independent partial sums on large reads to shorten the dependency chain.
  const stride=stop>=128?64:16
  const end=stop-stop%stride
  if(acc && stride===64)emit(0x66,0x0f,0xef,0xdb)
  function vector(offset:number,second=false){
    if(seq){
      if(masked)emit(0x66,0x0f,0x6f,0xd8,0x66,0x0f,0xdb,0xda)
      if(delta)emit(0xf3,0x0f,0x6f,0x5c,0x0a,offset,0x66,0x0f,0xfe,0xd8)
      emit(0xf3,0x0f,0x7f,masked||delta?0x5c:0x44,0x0a,offset)
      if(seq.ramp)emit(0x66,0x0f,bytes?0xfc:0xfe,0xc1)
    }else{
      emit(0xf3,0x0f,0x6f,0x4c,0x0a,offset)
      if(bytes)emit(0x66,0x0f,0xf6,0xca) // psadbw against zero
      emit(0x66,0x0f,0xfe,second?0xd9:0xc1)
    }
  }
  mark(head)
  for(let off=0;off<stride;off+=16)vector(off,!!(off&16))
  emit(0x83,0xc1,stride,0x81,0xf9);int32(end)
  relative(head,0x0f,0x82)
  for(let off=0;off<stop-end;off+=16)vector(off)
  if(stop!==end)emit(0x83,0xc1,stop-end)
  if(acc){
    if(stride===64)emit(0x66,0x0f,0xfe,0xc3)
    for(const shuffle of [0x4e,0xb1])
      emit(0x66,0x0f,0x70,0xc8,shuffle,0x66,0x0f,0xfe,0xc1)
    emit(0x66,0x0f,0x7e,0xc0)
    mem(acc,0x03)
  }else if(masked && stop<size)emit(0x66,0x0f,0xdb,0xc2)
  // Never touch bytes beyond the requested range, even for short tails.
  for(let off=0;off<size-stop;off+=width){
    if(seq){
      emit(0x66,0x0f,0x7e,0xc0,delta?0x01:bytes?0x88:0x89,0x44,0x0a,off)
      emit(0x66,0x0f,0x73,0xd8,width)
    }else if(bytes){
      emit(0x0f,0xb6,0x4c,0x0a,off,0x01,0xc8,0xb9);int32(stop)
    }else emit(0x03,0x44,0x0a,off)
  }
  if(acc)mem(acc,0x89)
  imm(n);mem(s.record,0x89)
  if(bytes){
    relative(done,0xe9)
    mark(slow)
    slowPath()
    mark(done)
  }
  return true
}
