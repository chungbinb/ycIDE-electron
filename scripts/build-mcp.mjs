import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../',import.meta.url))
const {metafile}=await build({
  absWorkingDir:root, platform:'node', target:'node22', format:'cjs', charset:'utf8',
  entryPoints:{generate:'scripts/mcp/catalog.ts','ycide-mcp':'scripts/mcp/serve.ts','compiler':'scripts/mcp/compiler.ts'},
  outdir:'out/mcp', outExtension:{'.js':'.cjs'}, bundle:true,metafile:true,
  banner:{js:'#!/usr/bin/env node'},
})
for(const output of Object.values(metafile.outputs)) {
  if(output.imports.some(i=>i.path==='electron'))throw Error('独立服务不能引入 Electron')
}
execFileSync(process.execPath,[join(root,'out/mcp/generate.cjs')],{cwd:root,stdio:['ignore','ignore','inherit']})
