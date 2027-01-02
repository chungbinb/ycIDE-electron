import { useUiLayoutStore } from '../../stores/uiLayoutStore'
import Icon from '../../components/Icon/Icon'

const names: Record<string, string> = {
  library: 'library',
  project: 'module',
  property: 'property',
  plugins: 'extension',
  git: 'source-control',
  libraries: 'library-manager',
  themes: 'toolbox',
}
const glyphs = {
  stack: <path d="M2 2h9v3H2zM4 7h9v3H4zM6 12h9v2H6z" />,
  watch: (
    <>
      <path d="M1 8Q8 -2 15 8Q8 18 1 8Z" />
      <circle cx="8" cy="8" r="2.5" fill="#83bafa" />
    </>
  ),
  variables: <path d="M1.5 2.5h13v11h-13zM1 6h14M1 10h14M6 6v7" />,
  conditions: (
    <>
      <circle cx="7" cy="8" r="5" fill="#dc5252" />
      <path d="M10 3l4 5-4 5" />
    </>
  ),
  search1: (
    <>
      <circle cx="6" cy="6" r="4.5" />
      <path d="M9 9l5 5M5 5l1-1v4" />
    </>
  ),
  search2: (
    <>
      <circle cx="6" cy="6" r="4.5" />
      <path d="M9 9l5 5M4.5 5Q6 2.5 7.5 5L5 8h3" />
    </>
  ),
  clips: <path d="M5 3H2.5v11h11V3H11M5 1.5h6v3H5zM5 8h6M5 11h5" />,
  hint: (
    <>
      <path
        fill="#ffe36c"
        stroke="#865706"
        d="M6.5 11.5V10C6.5 8.5 4 8 4 5a4 4 0 1 1 8 0c0 3-2.5 3.5-2.5 5v1.5Z"
      />
      <path d="M6 13h4M7 15h2" />
    </>
  ),
  compile: (
    <>
      <path d="M2 2.5h12v11H2zM2 5h12M4 7.5h6M4 9.5h7M4 11.5h4" />
    </>
  ),
  debug: (
    <>
      <path d="M2.5 2v12M7.5 2v12M12.5 2v12M1 5.5h14M1 10.5h14" />
      <path d="M5.5 3.5h4v4h-4z" fill="#7faee8" />
    </>
  ),
  terminal: (
    <>
      <path d="M1.5 2.5h13v11h-13zM4 6l2 2-2 2m4 0h4" />
    </>
  ),
  problems: (
    <>
      <path d="M8 1 15 14H1Z" fill="#ffde79" />
      <path d="M8 5v4m0 1v2" />
    </>
  ),
}
export default function PanelIcon({ id }: { id: string }) {
  const style = useUiLayoutStore((s) => s.skin?.definition.style)
  if (style?.finish !== 'bevel') return null
  const size = Math.max(12, (style.iconSize ?? 16) - 2)
  if (names[id]) return <Icon name={names[id]} size={size} colorMode="preserve-accent" />
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
      {glyphs[id as keyof typeof glyphs]}
    </svg>
  )
}
