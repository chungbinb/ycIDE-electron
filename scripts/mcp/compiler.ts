import { buildNativeProject, type NativeBuildOptions } from '../../src/main/compilers/native/build'

// Each build has its own process, independent of the IDE worker.
process.once('message',(options:NativeBuildOptions)=>{
  const result=buildNativeProject(options,undefined,msg=>process.send?.({progress:msg.text}))
  process.send?.({result},()=>process.disconnect())
})
