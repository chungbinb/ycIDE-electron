import Icon from '../../components/Icon/Icon'
import type { SkinCommand } from '../../../../shared/skin'

const icons: Partial<Record<SkinCommand | 'pause', string>> = {
  'file:newFile': 'new-document',
  'file:newProject': 'new-document',
  'file:openFile': 'open-folder',
  'file:openProject': 'open-folder',
  'file:save': 'save',
  'file:saveAs': 'save',
  'edit:undo': 'undo',
  'edit:redo': 'redo',
  'edit:find': 'search',
  'edit:replace': 'search',
  'nav:back': 'go-to-previous',
  'debug:run': 'run',
  'debug:stop': 'stop',
  'debug:stepInto': 'step-into',
  'debug:stepOver': 'step-over',
  'debug:stepOut': 'step-out',
  'debug:runToCursor': 'run-to-cursor',
  pause: 'pause',
  'tools:library': 'library-manager',
  'view:library': 'library',
  'view:search': 'search',
  'view:project': 'module',
  'view:property': 'property',
  'view:ai': 'spy',
  'git:open': 'source-control',
  'plugins:openManager': 'extension',
  'view:output': 'listbox',
  'window:list': 'listbox',
}
const glyphs = {
  'edit:cut': (
    <>
      <circle cx="4" cy="12" r="2.2" />
      <circle cx="12" cy="12" r="2.2" />
      <path d="m5.5 10.5 6-9m-7 0 6 9" />
    </>
  ),
  'edit:copy': (
    <>
      <path d="M6 11H1.5v-10H9v3M3.5 4h3M3.5 6h2" />
      <path d="M6.5 5H12l2.5 2.5v7h-8Z M9 9h3m-3 2h3" />
    </>
  ),
  'edit:paste': (
    <>
      <path fill="#e3ad51" d="M5 2.5H2v10h4m5-6v-4H8" />
      <path d="M5 1h4v3H5zM6.5 6h6l2 2v6.5h-8zM9 9.5h3M9 12h3" />
    </>
  ),
  'file:saveAll': (
    <>
      <path d="M4 11H1.5V1.5h9V4M4.5 4.5H13L14.5 6v8.5h-10Z" />
      <path stroke="#2260af" d="M6.5 5v3h5V5M7 14v-3.5h5V14" />
    </>
  ),
  'window:detach': <path d="M8 3H2v11h11V8M7 9l7-7m-5 0h5v5" />,
  'window:recall': <path d="M8 3H2v11h11V8M14 2l-8 8m0-5v5h5" />,
  'window:list': <path d="M1.5 2h13v12h-13zM4 5h8M4 8h8M4 11h8" />,
  'window:columns': (
    <>
      <path d="M1.5 2.5h13v11h-13zm6.5 0v11" />
      <path d="M2 5h12" stroke="#104dbe" strokeWidth="2" />
    </>
  ),
  'window:rows': (
    <>
      <path d="M1.5 1.5h13v13h-13ZM2 8h12" />
      <path d="M2 3h12M2 9.5h12" stroke="#104dbe" strokeWidth="2" />
    </>
  ),
  'window:cascade': (
    <>
      <path d="M5 11H1.5V1.5h10V5M5 5h9.5v9.5H5Z" />
      <path d="M2 3h9M5.5 6.5H14" stroke="#104dbe" strokeWidth="2" />
    </>
  ),
  'build:compile': (
    <>
      <path fill="#cf9b5f" d="m1.5 13 8-8 1.8 2-8 8z" />
      <path fill="#a0aaba" d="m5 4 2.5-2.5H10L15 6l-3 3-3-3-2 1Z" />
    </>
  ),
  'debug:toggleBreakpoint': <circle cx="8" cy="8" r="5.5" fill="#d6372b" stroke="#981d10" />,
  'tools:settings': (
    <>
      <path d="M2 4h12M2 8h12M2 12h12" />
      <path strokeWidth="2.5" d="M5 2v4m6 0v4m-5 0v4" />
    </>
  ),
  'help:topics': <path strokeWidth="2" d="M5 5a3.2 3.2 0 1 1 5 2.5Q8 9 8 10.5M8 12.5v1.7" />,
}
export function ToolIcon({ id, size, image }: { id: SkinCommand | 'pause'; size: number; image?: string }) {
  if (image) return <img width={size} height={size} src={image} alt="" draggable={false} />
  const shape = glyphs[id === 'build:static' ? 'build:compile' : (id as keyof typeof glyphs)]
  if (shape)
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.15"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {shape}
      </svg>
    )
  return <Icon name={icons[id] ?? 'toolbox'} size={size} colorMode="preserve-accent" />
}
