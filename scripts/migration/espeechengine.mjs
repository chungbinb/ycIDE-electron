export function configureSpeech(files) {
  const info = files['espeechengine.library.json']
  const manifest = files['espeechengine.commands.ycmd.json']
  const protocol = files['espeechengine.window-units.json']
  const voice = info.dataTypes.find(t => t.name === '机读文本')
  voice.nativeType = 'ycspeech::Voice'
  delete voice.members // 备份里的旧对象指针和保留位不属于公开成员。
  info.dataTypes.find(t => t.name === '语音识别').nativeType = 'ycspeech::Recognizer'
  Object.assign(protocol.windowUnits[0], {
    nonVisual: true, supportedTargets: ['windows'], toolboxCategory: '功能组件',
    description: '明确调用“创建”后开始使用麦克风，调用“释放”停止。识别结果由“识别到语音”事件返回。',
  })
  const calls = {
    Speek: '{h}.speak({0}, {1}, {2|0}, {3|nullptr})',
    SpeekToWav: '{h}.save({0}, {1}, {2})',
    StopSpeek: '{h}.stop()', PauseSpeek: '{h}.pause()', ResumeSpeek: '{h}.resume()',
    SetVolume: '{h}.volume({0})', SetRate: '{h}.rate({0})',
    EnumAllVoice: 'yc_ary_from_text({h}.voices())', SetVoice: '{h}.select({0})',
    IsValid: '{h}.available()', ReCreateAndInit: '{h}.reset()',
    SetUpSR: 'ycspeech::object({receiver}).start({0}, {1}, {textEvent:识别到语音})',
    ReleaseSR: 'ycspeech::object({receiver}).stop()',
    Training: 'ycspeech::object({receiver}).train()',
    AddWord: 'ycspeech::object({receiver}).phrases({0})',
  }
  protocol.controlMethodBindings = []
  for (const c of manifest.commands) {
    if (c.isHidden) continue
    const id = c.commandId.split('.')[1]
    if (id === 'Training') c.summary = '调用当前 Windows 识别引擎的用户训练向导。需要先创建引擎，不支持训练时返回假。'
    if (!calls[id]) throw Error('未知语音方法 ' + id)
    if (id === 'SetUpSR') c.summary = '开始使用麦克风识别语音。需要安装对应语言的 SAPI 识别引擎和窗口消息循环。失败返回假。'
    if (id === 'IsValid') c.summary = '检查 Windows SAPI 语音合成引擎和声音是否可用。'
    if (id === 'ReCreateAndInit') c.summary = '重新初始化机读文本，优先选择中文语音库。'
    protocol.controlMethodBindings.push({ unit: c.ownerTypeName, member: c.displayName, memberEnglishName: id, call: calls[id] })
  }
  files['plugin.json'].description = info.description = '使用 Windows SAPI 朗读文本、保存 WAV、识别语音。识别与训练取决于本机安装的引擎。'
}
