const objects={
  三维页面:'IDirect3DSurface9',设备:'IDirect3DDevice9',资源:'IDirect3DResource9',纹理:'IDirect3DTexture9',基础纹理:'IDirect3DBaseTexture9',
  立体纹理:'IDirect3DVolumeTexture9',立方体纹理:'IDirect3DCubeTexture9',顶点缓冲:'IDirect3DVertexBuffer9',顶点着色器:'IDirect3DVertexShader9',
  顶点声明:'IDirect3DVertexDeclaration9',索引缓冲:'IDirect3DIndexBuffer9',模型:'ID3DXMesh',状态块:'IDirect3DStateBlock9',
  交换链:'IDirect3DSwapChain9',立体:'IDirect3DVolume9',像素着色器:'IDirect3DPixelShader9',
}
const records={
  矩形:'Rect',三维向量:'V3',四维向量:'V4',变换矩阵:'Matrix',平面:'Plane',视见区:'View',灯光:'Light',材质:'Material',全局唯一标识符:'Guid',
  顶点缓冲描述:'VertexDesc',顶点成员:'Element',索引缓冲描述:'IndexDesc',设备参数:'Params',颜色:'Color',页面信息:'SurfaceDesc',
  锁定矩形区域:'Locked',调色板单元:'Palette',显示模式:'Mode',立体空间:'Box',空间描述:'VolumeDesc',设备技术特性:'Caps',
  图像文件信息:'Image',模型属性表:'Range',相交信息:'Hit',
}
const types={}
for(const [t,n] of Object.entries(objects))types[t]='yc3::R'+n
for(const [t,n] of Object.entries(records))types[t]='yc3::'+n
const calls={
  134:'=yc3::texture({h},{0},{1})',137:'=yc3::dc({h})',138:'=yc3::check({h},{0},{1|yc3::Rect()})',139:'=yc3::lock({h},{0},{1|yc3::Rect()})',
  144:'=yc3::create({h},{0},{1},{2},{3})',148:'=yc3::clear({h},{0},{1},{2|1},{3|0},{4|yc3::Rect()})',
  159:'=yc3::clip({h},{0},{1})',167:'=yc3::palette({h},{0},{1})',172:'=yc3::caps({h},{0})',177:'=yc3::state({h},0,0)',
  179:'=yc3::state({h},1,{0})',181:'=yc3::state({h},2,{0})',185:'=yc3::getClip({h},{0})',191:'=yc3::update({h},{0},{1|yc3::Rect()},{2},{3|0},{4|0})',
  201:'=yc3::declaration({h},{0},{1})',205:'=yc3::state({h},3,0)',210:'=yc3::shader({h},{0},{1})',215:'=yc3::shader({h},{0},{1})',
  220:'=yc3::adapters()',221:'=yc3::modes({0},{1})',222:'=yc3::display({0|0},{1})',
  223:'=yc3::checkType({0|0},{1},{2},{3},{4})',224:'=yc3::checkFormat({0|0},{1},{2},{3},{4},{5})',
  244:'=int(({0}) | (({1} & 15) << D3DFVF_TEXCOUNT_SHIFT))',287:'=D3DCOLOR_ARGB({0},{1},{2},{3})',288:'=yc3::bits({0})',
  336:'=yc3::clean({0},{1},{2},{3})',337:'=yc3::bounds({0},{1},{2},{3},{4})',338:'=yc3::sphere({0},{1},{2},{3},{4})',
  339:'=yc3::normals({0},{1|yc3::Array()})',340:'=yc3::tangents({0},{1},{2},{3},{4},{5})',
  341:'=yc3::strip({0},{1},{2},{3},{4})',342:'=yc3::strips({0},{1},{2},{3},{4},{5},{6})',
  343:'=yc3::mesh({0},{1},{2},{3},{4},{5})',344:'=yc3::meshFvf({0},{1},{2},{3},{4},{5})',
  345:'=yc3::intersect({0},{1},{2},{3},yc3::out({4|nullptr}),yc3::out({5|nullptr}),yc3::out({6|nullptr}),yc3::out({7|nullptr}))',
  346:'=yc3::loadMesh({0},{1},{2},yc3::out({3|nullptr}),yc3::out({4|nullptr}),yc3::out({5|nullptr}),{6})',
  349:'=yc3::saveMesh({0},{1},{2|yc3::Array()},{3},{4|0},{5|0},{6})',
  356:'=yc3::clone({h},{0},{1},{2},{3})',362:'=yc3::attributes({h},{0})',
}
const enums={内存池类型:'D3DPOOL',立方体面:'D3DCUBEMAP_FACES',纹理过滤类型:'D3DTEXTUREFILTERTYPE',页面格式:'D3DFORMAT',多重采样类型:'D3DMULTISAMPLE_TYPE',变换状态:'D3DTRANSFORMSTATETYPE',渲染状态:'D3DRENDERSTATETYPE',纹理层状态类型:'D3DTEXTURESTAGESTATETYPE',图像文件格式:'D3DXIMAGE_FILEFORMAT'}
function math(k,c,fn){
  const args=c.params.map((p,i)=>records[p.type]?'yc3::ptr({'+i+(p.optional?'|yc3::'+records[p.type]+'()':'')+'})':'{'+i+'}')
  const self='yc3::ptr({h})'
  if(k===333||k===334)return '=yc3::dot({h},{0},'+(k===333)+')'
  if(k===294)args.length=0
  if(k>=289&&k<=309&&k!==290||[311,313,314,316,332,333,334,335].includes(k))args.unshift(self)
  if(k===323)args[0]='(D3DXQUATERNION*)'+args[0]
  if(k===310)args[2]='(D3DXQUATERNION*)'+args[2]
  if(k===313)args.unshift('nullptr')
  if(k===330||k===331)args.unshift(self)
  if(!records[c.returnType])return '='+fn+'('+args.join(',')+')'
  args.unshift('yc3::ptr(output)')
  return '=([&](){yc3::'+records[c.returnType]+' output{}; '+fn+'('+args.join(',')+');return output;}())'
}
function binding(c){
  const k=c.commandIndex,fn=c.commandId.split('.')[1].replace(/_\d+$/,'')
  if(k>=289&&k<=335)return math(k,c,fn)
  const args=c.params.map((p,i)=>{
    const v='{'+i+(p.optional?'|'+(records[p.type]?'yc3::'+records[p.type]+'()':objects[p.type]?'yc3::Ref<'+objects[p.type]+'>()':'0'):'')+'}'
    if(objects[p.type])return '('+v+').'+(p.isVariable?'put()':'get()')
    if(records[p.type])return 'yc3::ptr('+v+')'
    if(enums[p.type]&&!p.isVariable)return '('+enums[p.type]+')('+v+')'
    return v
  })
  if(k>=245&&k<=286){
    for(const [j,p] of c.params.entries()){
      if(p.type==='字节集')args[j]='({'+j+'}).data(),UINT(({'+j+'}).size())'
      if(p.type==='调色板单元')args[j]='yc3::paletteData({'+j+(p.optional?'|yc3::Palette()':'')+'})'
      if(p.isVariable&&p.type==='整数型')args[j]='(UINT*)&{'+j+'}'
      if(p.isVariable&&p.type==='页面格式')args[j]='(D3DFORMAT*)&{'+j+'}'
    }
    if([284,286].includes(k))args.splice(3,0,'nullptr')
    if(k===285)args.push('nullptr')
    if([254,255].includes(k))args[args.length-1]='{'+(args.length-1)+'}.put()'
    const f=fn+(/FromFile(Ex)?$|ToFile$/.test(fn)?'W':'')
    return '=SUCCEEDED('+f+'('+args.join(',')+'))'
  }
  if(fn==='GetDevice')args[0]='{0}.put()'
  if(['FreePrivateData','GetPrivateData','SetPrivateData'].includes(fn)){
    return '=yc3::'+({FreePrivateData:'freeData',SetPrivateData:'setData',GetPrivateData:'getData'}[fn])+'({h},{0}'+(args.length>1?',{1}':'')+(args.length>2?',{2|0}':'')+')'
  }
  if(['WriteData','ReadData'].includes(fn))return '=yc3::data({h},'+(fn==='WriteData')+','+c.params.map((_,i)=>'{'+i+'}').join(',')+')'
  if(k>=372)return '=yc3::meshData({h},'+k+','+(k%2?'{0|0},{1}':'0,{0}')+')'
  if(k===123||k===363)return '=yc3::elements({h},{0})'
  if(k>=211&&k<=217&&![213,214,215].includes(k))return '=yc3::constants({h},'+(k<215)+',{0},{1},{2})'
  if(k===5)return '=yc3::levels({h})'
  const cast=(i,type)=>{args[i]='('+type+')('+args[i]+')'}
  if(k===93)args.splice(0,1,'IID_IDirect3DVolumeTexture9','(void**){0}.put()')
  if(k===141)cast(0,'HDC')
  if(k===151||k===240)args.splice(2,1,'(HWND)(intptr_t){2|0}','nullptr',...(k===240?['0']:[]))
  if([152,196,198,199,200,206,207,208].includes(k)){
    args[args.length-1]='{'+(args.length-1)+'}.put()'
    if(k!==196)args.push('nullptr')
    if(k===198)args.splice(2,0,'D3DFMT_INDEX16')
  }
  if([153,154].includes(k))cast(0,'D3DPRIMITIVETYPE')
  if(k===169)cast(1,'D3DSAMPLERSTATETYPE')
  if(k===173||k===235)args.splice(k===173?2:1,0,'D3DBACKBUFFER_TYPE_MONO')
  if(k===189)cast(4,'D3DTEXTUREFILTERTYPE')
  if(k===192)cast(0,'D3DSTATEBLOCKTYPE')
  if(k===195)args.push(args.splice(1,1)[0])
  if([173,174,182,187,192,194,203,214,219,235,357,366,371].includes(k))args[args.length-1]='{'+(c.params.length-1)+'}.put()'
  const method=({146:'LightEnable',170:'SetSoftwareVertexProcessing',183:'GetSoftwareVertexProcessing',138:'GetDesc'})[k]||fn
  const call='{h}.get()->'+method+'('+args.join(',')+')'
  if(c.returnType==='无返回值')return '=({h}.get()?'+call+':void())'
  if(c.returnType==='逻辑型')return '=(!!{h}.get()&&'+(k===188?call:'SUCCEEDED('+call+')')+')'
  return '=({h}.get()?int('+call+'):0)'
}
export const direct3d={
  description:'Direct3D 9 设备、资源、模型及 D3DX 数学库。需安装 64 位 D3DX9_43 运行时。',
  types,structs:Object.keys(records),calls,
  prepare(info,m){
    for(const t of info.dataTypes)if(records[t.name]){
      delete t.isEnum
      for(const member of t.members||[])if(['设备窗口句柄','锁定的数据'].includes(member.name))member.type='长整数型'
    }
    for(const c of m.commands){
      if(c.isHidden)continue
      const k=c.commandIndex,p=c.params
      if(k===137)c.returnType='长整数型'
      if(k===141||k===144||k===151||k===240)p[k===141?0:k===144?1:2].type='长整数型'
      if(k===310)p[2].type='四维向量'
      if(k===323)p[0].type='四维向量'
      if(k===59||k===60||k===89)p[1].type='整数型'
      if(k===337||k===338)p[0].isArray=true
      if(k===349)p[4].type='整数型'
      if(k===248)p[0].isVariable=false
      if(k===256)p.at(-1).isVariable=true
      if(!calls[k])calls[k]=binding(c)
    }
  }
}
