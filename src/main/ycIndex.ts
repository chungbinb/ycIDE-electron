import { createHash } from 'node:crypto'
import type { ModuleInfo, ModuleSymbol } from '../shared/modules'

// YEC 3/4: magic, SHA-256 of the remaining bytes, LE index length, UTF-8 public
// index, portable bundle. The index is never trusted as executable input.
const magic = Buffer.from([89,69,67,0,4])
const digest = (bytes:Buffer) => createHash('sha256').update(bytes).digest()
const limit = 2*1024*1024
export type ModuleArch = 'x86'|'x64'

function publicFields(info:ModuleInfo) {
  return {metadata:info.metadata,language:info.language,dependencies:info.dependencies,
    symbols:info.symbols.map(s=>({...s,sourceAvailable:false}))}
}

export function withIndex(image:Buffer,info:ModuleInfo,architectures:ModuleArch[]) {
  const index=Buffer.from(JSON.stringify({platform:'windows',architectures,...publicFields(info)}))
  if(index.length>limit)throw Error('模块公开接口索引超过 2 MB')
  const length=Buffer.alloc(4)
  length.writeUInt32LE(index.length)
  const body=Buffer.concat([length,index,image])
  return Buffer.concat([magic,digest(body),body])
}

function validSymbol(s:ModuleSymbol) {
  const text=(v:unknown)=>typeof v==='string'
  return s && [s.category,s.name,s.ownerTypeName,s.description,s.returnType].every(text)
    && typeof s.callable==='boolean' && s.sourceAvailable===false
    && Array.isArray(s.params) && s.params.every(p=>p && [p.name,p.type,p.description].every(text)
      && [p.optional,p.isVariable,p.isArray].every(b=>typeof b==='boolean'))
    && (s.members===undefined || (Array.isArray(s.members)&&s.members.every(m=>m&&[m.name,m.type,m.description].every(text))))
    && (s.resourceSize===undefined || Number.isSafeInteger(s.resourceSize))
}

export function openIndex(bytes:Buffer, info:ModuleInfo) {
  if(!bytes.subarray(0,4).equals(magic.subarray(0,4)) || ![3,4].includes(bytes[4]))return
  const body=bytes.subarray(37)
  if(body.length<4 || !digest(body).equals(bytes.subarray(5,37)))throw Error('YEC 模块损坏，完整性校验失败')
  const length=body.readUInt32LE()
  const image=body.subarray(4+length)
  if(!length || length>limit || !image.subarray(0,5).equals(Buffer.from([89,69,67,0,2])))throw Error('YEC 接口索引长度或实现版本无效')
  const data=JSON.parse(body.subarray(4,4+length).toString('utf8'))
  const {architectures,metadata,language,dependencies,symbols}=data
  if(data.platform!=='windows'||!Array.isArray(architectures)||!architectures.length||
    architectures.some(a=>a!=='x86'&&a!=='x64')||new Set(architectures).size!==architectures.length||
    !metadata||![metadata.name,metadata.author,metadata.description,metadata.version].every(v=>typeof v==='string')||
    (language!==undefined&&language!==2&&language!==3)||!Array.isArray(dependencies)||dependencies.some(d=>typeof d!=='string')||
    !Array.isArray(symbols)||!symbols.length||!symbols.every(validSymbol))throw Error('YEC 公开接口索引无效')
  Object.assign(info,{formatVersion:bytes[4],architectures,metadata,language,dependencies,symbols})
  const expected=JSON.stringify(publicFields(info))
  return {image,verify(decoded:ModuleInfo){
    if(JSON.stringify(publicFields(decoded))!==expected)throw Error('YEC 公开接口索引与实现不一致')
  }}
}
