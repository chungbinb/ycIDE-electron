/**
 * SVG Icon component using VS 2022 Image Library icons.
 * Normalizes SVG colors to currentColor so icon tint follows theme tokens.
 */

import { createContext, useContext, memo, useEffect, useRef } from 'react'

// Toolbar icons
import NewDocumentSvg from '../../assets/icons/NewDocument.svg?raw'
import OpenFolderSvg from '../../assets/icons/OpenFolder.svg?raw'
import SaveSvg from '../../assets/icons/Save.svg?raw'
import UndoSvg from '../../assets/icons/Undo.svg?raw'
import RedoSvg from '../../assets/icons/Redo.svg?raw'
import RunSvg from '../../assets/icons/Run.svg?raw'
import LibraryManagerSvg from '../../assets/icons/LibraryManager.svg?raw'
import LibrarySvg from '../../assets/icons/Library.svg?raw'
import ToolboxSvg from '../../assets/icons/Toolbox.svg?raw'
import CollapseLeftSvg from '../../assets/icons/CollapseLeft.svg?raw'
import ExpandRightSvg from '../../assets/icons/ExpandRight.svg?raw'
import ZoomSvg from '../../assets/icons/Zoom.svg?raw'
import BranchSvg from '../../assets/icons/Branch.svg?raw'
import ExtensionApplicationSvg from '../../assets/icons/ExtensionApplication.svg?raw'
import UserSvg from '../../assets/icons/User.svg?raw'
import FieldSvg from '../../assets/icons/Field.svg?raw'
import MeasureTreeSvg from '../../assets/icons/MeasureTree.svg?raw'
import ConePreviewSvg from '../../assets/icons/ConePreview.svg?raw'
import SpySvg from '../../assets/icons/Spy.svg?raw'

// Debug icons
import StopSvg from '../../assets/icons/Stop.svg?raw'
import PauseSvg from '../../assets/icons/Pause.svg?raw'
import StatusStoppedOutlineSvg from '../../assets/icons/StatusStoppedOutline.svg?raw'
import StepIntoSvg from '../../assets/icons/StepInto.svg?raw'
import StepOverSvg from '../../assets/icons/StepOver.svg?raw'
import StepOutSvg from '../../assets/icons/StepOut.svg?raw'
import GoToCurrentLineSvg from '../../assets/icons/GoToCurrentLine.svg?raw'
import GoToPreviousSvg from '../../assets/icons/GoToPrevious.svg?raw'

// Alignment icons
import AlignLeftSvg from '../../assets/icons/AlignLeft.svg?raw'
import AlignRightSvg from '../../assets/icons/AlignRight.svg?raw'
import AlignTopSvg from '../../assets/icons/AlignTop.svg?raw'
import AlignBottomSvg from '../../assets/icons/AlignBottom.svg?raw'
import CenterHorizontallySvg from '../../assets/icons/CenterHorizontally.svg?raw'
import CenterVerticallySvg from '../../assets/icons/CenterVertically.svg?raw'
import AlignHorizontalStretchSvg from '../../assets/icons/AlignHorizontalStretch.svg?raw'
import AlignVerticalStretchSvg from '../../assets/icons/AlignVerticalStretch.svg?raw'
import MakeSameHeightSvg from '../../assets/icons/MakeSameHeight.svg?raw'
import MoveUpSvg from '../../assets/icons/MoveUp.svg?raw'

// Tree / sidebar icons
import FolderClosedSvg from '../../assets/icons/FolderClosed.svg?raw'
import FolderOpenedSvg from '../../assets/icons/FolderOpened.svg?raw'
import ModuleSvg from '../../assets/icons/Module.svg?raw'
import MethodSvg from '../../assets/icons/Method.svg?raw'
import WindowsFormSvg from '../../assets/icons/WindowsForm.svg?raw'
import ProcedureSvg from '../../assets/icons/Procedure.svg?raw'
import ClassSvg from '../../assets/icons/Class.svg?raw'
import DocumentCollectionSvg from '../../assets/icons/DocumentCollection.svg?raw'
import EventSvg from '../../assets/icons/Event.svg?raw'
import PropertySvg from '../../assets/icons/Property.svg?raw'

// Toolbox / control icons
import TextBoxSvg from '../../assets/icons/TextBox.svg?raw'
import LabelSvg from '../../assets/icons/Label.svg?raw'
import ListBoxSvg from '../../assets/icons/ListBox.svg?raw'
import GroupBoxSvg from '../../assets/icons/GroupBox.svg?raw'
import ProgressBarSvg from '../../assets/icons/ProgressBar.svg?raw'
import TimerSvg from '../../assets/icons/Timer.svg?raw'
import RadioButtonSvg from '../../assets/icons/RadioButton.svg?raw'
import MonthCalendarSvg from '../../assets/icons/MonthCalendar.svg?raw'
import DateTimePickerSvg from '../../assets/icons/DateTimePicker.svg?raw'
import SliderSvg from '../../assets/icons/Slider.svg?raw'
import TabSvg from '../../assets/icons/Tab.svg?raw'
import MutuallExclusiveCheckboxSvg from '../../assets/icons/MutuallExclusiveCheckbox.svg?raw'
import ButtonSvg from '../../assets/icons/Button.svg?raw'
import ImageButtonSvg from '../../assets/icons/ImageButton.svg?raw'
import CursorSvg from '../../assets/icons/Cursor.svg?raw'
import HorizontalScrollBarSvg from '../../assets/icons/HorizontalScrollBar.svg?raw'
import VerticalScrollBarSvg from '../../assets/icons/VerticalScrollBar.svg?raw'
import DataGridSvg from '../../assets/icons/DataGrid.svg?raw'
import DataSourceSvg from '../../assets/icons/DataSource.svg?raw'
import SerialPortSvg from '../../assets/icons/SerialPort.svg?raw'
import ServerSvg from '../../assets/icons/Server.svg?raw'
import CustomControlSvg from '../../assets/icons/CustomControl.svg?raw'
import SelectObjectSvg from '../../assets/icons/SelectObject.svg?raw'
import DialogSvg from '../../assets/icons/Dialog.svg?raw'
import PanelSvg from '../../assets/icons/Panel.svg?raw'
import NetworkSvg from '../../assets/icons/Network.svg?raw'
import ImageSvg from '../../assets/icons/Image.svg?raw'
import ColorPickerSvg from '../../assets/icons/ColorPicker.svg?raw'
import SpinnerSvg from '../../assets/icons/Spinner.svg?raw'
import HyperLinkSvg from '../../assets/icons/HyperLink.svg?raw'
import EditSvg from '../../assets/icons/Edit.svg?raw'
import QuestionMarkSvg from '../../assets/icons/QuestionMark.svg?raw'

/** Icon name registry */
export const ICON_MAP: Record<string, string> = {
  // Toolbar
  'new-document': NewDocumentSvg,
  'open-folder': OpenFolderSvg,
  'save': SaveSvg,
  'undo': UndoSvg,
  'redo': RedoSvg,
  'run': RunSvg,
  'stop': StopSvg,
  'status-stopped-outline': StatusStoppedOutlineSvg,
  'pause': PauseSvg,
  'step-into': StepIntoSvg,
  'step-over': StepOverSvg,
  'step-out': StepOutSvg,
  'run-to-cursor': GoToCurrentLineSvg,
  'go-to-previous': GoToPreviousSvg,
  'library': LibrarySvg,
  'library-manager': LibraryManagerSvg,
  'toolbox': ToolboxSvg,
  'collapse-left': CollapseLeftSvg,
  'expand-right': ExpandRightSvg,
  'search': ZoomSvg,
  'source-control': BranchSvg,
  'extension': ExtensionApplicationSvg,
  'account': UserSvg,
  'dll-command': MeasureTreeSvg,
  'spy': SpySvg,

  // Alignment
  'align-left': AlignLeftSvg,
  'align-right': AlignRightSvg,
  'align-top': AlignTopSvg,
  'align-bottom': AlignBottomSvg,
  'center-h': CenterHorizontallySvg,
  'center-v': CenterVerticallySvg,
  'same-width': AlignHorizontalStretchSvg,
  'same-height': AlignVerticalStretchSvg,
  'same-size': MakeSameHeightSvg,
  'move-up': MoveUpSvg,

  // Tree
  'folder-closed': FolderClosedSvg,
  'folder-opened': FolderOpenedSvg,
  'module': ModuleSvg,
  'method': MethodSvg,
  'windows-form': WindowsFormSvg,
  'procedure': ProcedureSvg,
  'class': ClassSvg,
  'field': FieldSvg,
  'dll': MeasureTreeSvg,
  'constant': ConePreviewSvg,
  'resource-view': DocumentCollectionSvg,
  'event': EventSvg,
  'property': PropertySvg,

  // Toolbox controls
  'textbox': TextBoxSvg,
  'label': LabelSvg,
  'listbox': ListBoxSvg,
  'groupbox': GroupBoxSvg,
  'progressbar': ProgressBarSvg,
  'timer': TimerSvg,
  'radiobutton': RadioButtonSvg,
  'month-calendar': MonthCalendarSvg,
  'date-picker': DateTimePickerSvg,
  'slider': SliderSvg,
  'tab': TabSvg,
  'checkbox': MutuallExclusiveCheckboxSvg,
  'button': ButtonSvg,
  'image-button': ImageButtonSvg,
  'cursor': CursorSvg,
  'hscrollbar': HorizontalScrollBarSvg,
  'vscrollbar': VerticalScrollBarSvg,
  'datagrid': DataGridSvg,
  'datasource': DataSourceSvg,
  'serialport': SerialPortSvg,
  'server': ServerSvg,
  'custom-control': CustomControlSvg,
  'select-object': SelectObjectSvg,
  'dialog': DialogSvg,
  'panel': PanelSvg,
  'network': NetworkSvg,
  'image': ImageSvg,
  'color-picker': ColorPickerSvg,
  'spinner': SpinnerSvg,
  'hyperlink': HyperLinkSvg,
  'edit': EditSvg,
  'unknown-unit': QuestionMarkSvg,
}

function stripSvgTitle(raw: string): string {
  return raw.replace(/<title[\s\S]*?<\/title>/gi, '')
}

/**
 * Scope SVG internal CSS class names with a unique prefix to prevent
 * collisions when multiple SVGs are inlined in the same document.
 */
function scopeSvgStyles(svgHtml: string, scope: string): string {
  // Prefix class names in <style> block: .className → .scope__className
  // Use (?!\d) to avoid matching decimal numbers like 0.1 in "opacity: 0.1"
  svgHtml = svgHtml.replace(/<style>([\s\S]*?)<\/style>/gi, (_match, css: string) => {
    const scopedCss = css.replace(/\.(?!\d)([\w-]+)/g, `.${scope}__$1`)
    return `<style>${scopedCss}</style>`
  })
  // Prefix class names in element attributes: class="cls1 cls2" → class="scope__cls1 scope__cls2"
  svgHtml = svgHtml.replace(/\bclass="([^"]*)"/gi, (_match, classes: string) => {
    const scopedClasses = classes.trim().split(/\s+/).filter(Boolean).map(c => `${scope}__${c}`).join(' ')
    return `class="${scopedClasses}"`
  })
  return svgHtml
}

/** Normalize svg color declarations so tint follows currentColor */
function normalizeSvgColor(raw: string, scope: string): string {
  return scopeSvgStyles(
    stripSvgTitle(raw)
      .replace(/\s(fill|stroke)="(?!none|currentColor)[^"]*"/gi, ' $1="currentColor"')
      .replace(/(fill|stroke)\s*:\s*(?!none|currentColor)[^;"]+/gi, '$1: currentColor'),
    scope
  )
}

/** Default grey colors used by VS 2022 light-variant SVGs for structural elements */
const DEFAULT_GREY_PATTERN = /#(?:212121|1e1e1e|252526|2d2d2d|1f1f1f)\b/gi

/**
 * Replace only default grey fills/strokes with currentColor, keeping accent colors intact.
 * This lets structural parts follow theme color while colored accents (blue, yellow, red, green) remain.
 */
function normalizeGreyOnly(raw: string, scope: string): string {
  return scopeSvgStyles(
    stripSvgTitle(raw)
      .replace(/\s(fill|stroke)="(#(?:212121|1e1e1e|252526|2d2d2d|1f1f1f))"/gi, ' $1="currentColor"')
      .replace(/(fill|stroke)\s*:\s*(#(?:212121|1e1e1e|252526|2d2d2d|1f1f1f))\s*([;"])/gi, '$1: currentColor$3'),
    scope
  )
}

/** Cache processed SVG strings keyed by "name_mode" */
const _svgCache = new Map<string, string>()

export type IconColorMode = 'themed' | 'original' | 'preserve-accent'

interface IconProps {
  name: string
  size?: number
  className?: string
  title?: string
  preserveOriginalColors?: boolean
  /** Icon color mode: 'themed' = all→currentColor, 'original' = keep all, 'preserve-accent' = grey→currentColor + keep accents */
  colorMode?: IconColorMode
}

export const IconStyleContext = createContext<'skin' | 'original' | 'gray' | undefined>(undefined)
function Icon({ name, size = 16, className = '', title, preserveOriginalColors = false, colorMode }: IconProps): React.JSX.Element | null {
  // Hook 必须无条件调用（图标名缺失时也一样），提前返回放在所有 Hook 之后。
  const iconRef = useRef<HTMLSpanElement>(null)
  const raw = ICON_MAP[name]
  const style = useContext(IconStyleContext)
  const effectiveMode: IconColorMode = style === 'original' ? 'original' : colorMode ?? (preserveOriginalColors ? 'original' : 'themed')
  const cacheKey = `${name}_${effectiveMode}`
  let processedSvg = raw ? _svgCache.get(cacheKey) : undefined
  if (raw && !processedSvg) {
    // 内联 SVG 的 style 在整个文档生效，同名图标不同配色模式必须隔离。
    switch (effectiveMode) {
      case 'original':
        processedSvg = scopeSvgStyles(stripSvgTitle(raw), cacheKey)
        break
      case 'preserve-accent':
        processedSvg = normalizeGreyOnly(raw, cacheKey)
        break
      default:
        processedSvg = normalizeSvgColor(raw, cacheKey)
        break
    }
    _svgCache.set(cacheKey, processedSvg)
  }

  useEffect(() => {
    if (!iconRef.current) return
    iconRef.current.style.width = `${size}px`
    iconRef.current.style.height = `${size}px`
  }, [size])

  if (!raw || !processedSvg) return null

  return (
    <span
      ref={iconRef}
      data-icon-style={style}
      className={`vs-icon ${className}`}
      title={title}
      aria-label={title}
      dangerouslySetInnerHTML={{ __html: processedSvg }}
    />
  )
}

// 图标颜色由 CSS 变量驱动。属性不变时保留已有 SVG，避免切换文档时反复解析图标。
export default memo(Icon)

/**
 * Map a 易语言 component type name to an icon name for the toolbox.
 */
export const UNIT_ICON_MAP: Record<string, string> = {
  '窗口': 'windows-form',
  '按钮': 'button',
  '编辑框': 'textbox',
  '标签': 'label',
  '图片框': 'image',
  '列表框': 'listbox',
  '组合框': 'listbox',
  '选择框': 'checkbox',
  '单选框': 'radiobutton',
  '分组框': 'groupbox',
  '进度条': 'progressbar',
  '时钟': 'timer',
  '选择列表框': 'listbox',
  '横向滚动条': 'hscrollbar',
  '纵向滚动条': 'vscrollbar',
  '通用对话框': 'dialog',
  '拖放对象': 'cursor',
  '画板': 'panel',
  '超级列表框': 'datagrid',
  '选择夹': 'tab',
  '影像框': 'image',
  '日期框': 'date-picker',
  '月历': 'month-calendar',
  '驱动器框': 'custom-control',
  '目录框': 'folder-closed',
  '文件框': 'custom-control',
  '颜色选择器': 'color-picker',
  '超级编辑框': 'edit',
  '状态条': 'custom-control',
  '工具条': 'toolbox',
  '树型框': 'custom-control',
  '数据报表': 'datagrid',
  '图片组': 'image',
  '外形框': 'custom-control',
  '超级链接框': 'hyperlink',
  '调节器': 'spinner',
  '滑块条': 'slider',
  '数据报': 'network',
  '客户': 'network',
  '服务器': 'server',
  '端口': 'serialport',
  '表格': 'datagrid',
  '数据源': 'datasource',
  '图形按钮': 'image-button',
  '打印机': 'custom-control',
  '通用提供者': 'custom-control',
  '数据库提供者': 'datasource',
  '外部数据库': 'datasource',
  '外部数据提供者': 'datasource',
}

export const UNIT_ICON_FILE_MAP: Record<string, string> = {
  'BindingNavigator_16x.png': 'datasource',
  'BindingSource_16x.png': 'datasource',
  'Button_16x.png': 'button',
  'Checkbox_16x.png': 'checkbox',
  'CheckboxList_16x.png': 'listbox',
  'ClientStatistcs_16x.png': 'network',
  'ColorDialog_16x.png': 'color-picker',
  'ComboBox_16x.png': 'listbox',
  'Cursor_16x.png': 'cursor',
  'DatabaseGroup_16x.png': 'datasource',
  'DatePicker_16x.png': 'date-picker',
  'Diagram_16x.png': 'network',
  'Driver_16x.png': 'custom-control',
  'FolderBrowserDialogControl_16x.png': 'folder-closed',
  'GroupBox_16x.png': 'groupbox',
  'HorizontalScrollBarControl_16x.png': 'hscrollbar',
  'Image_16x.png': 'image',
  'ImageButton_16x.png': 'image-button',
  'Label_16x.png': 'label',
  'LinkButton_16x.png': 'hyperlink',
  'ListBox_16x.png': 'listbox',
  'ListView_16x.png': 'datagrid',
  'MaskedTextbox_16x.png': 'textbox',
  'Media_16x.png': 'image',
  'MenuItem_16x.png': 'custom-control',
  'MonthCalendar_16x.png': 'month-calendar',
  'OpenfileDialog_16x.png': 'dialog',
  'PaintBrush_16x.png': 'panel',
  'Panel_16x.png': 'panel',
  'PrintDialog_16x.png': 'dialog',
  'ProgressBar_16x.png': 'progressbar',
  'ProjectFilterFile_16x.png': 'custom-control',
  'RadioButton_16x.png': 'radiobutton',
  'Relationship_16x.png': 'datasource',
  'RichTextBox_16x.png': 'edit',
  'SerialPort_16x.png': 'serialport',
  'ServerReport_16x.png': 'server',
  'Slider_16x.png': 'slider',
  'SpinButton_16x.png': 'spinner',
  'StatusStrip_16x.png': 'custom-control',
  'Tab_16x.png': 'tab',
  'Table_16x.png': 'datagrid',
  'TableAdapter_16x.png': 'datasource',
  'TextArea_16x.png': 'edit',
  'TextBox_16x.png': 'textbox',
  'Timer_16x.png': 'timer',
  'ToolBar_16x.png': 'toolbox',
  'TreeView_16x.png': 'custom-control',
  'VerticalScrollBarControl_16x.png': 'vscrollbar',
  'VideoCamera_16x.png': 'image',
}

export function resolveUnitIconName(unitName: string, iconFileName?: string, libraryName?: string): string {
  const iconFile = typeof iconFileName === 'string' ? iconFileName.trim() : ''
  if (iconFile) {
    const fileName = iconFile.replace(/\\/g, '/').split('/').pop() || iconFile
    const mapped = UNIT_ICON_FILE_MAP[fileName]
    if (mapped && ICON_MAP[mapped]) return mapped
  }
  // 组件中文名映射对核心库与第三方库通用：没有图标文件的单元（如拖放对象、超级列表框）不会再退成未知问号。
  // libraryName 保留在签名里供调用方传参，未知库仍由下面的兜底处理。
  void libraryName
  return UNIT_ICON_MAP[unitName] || 'unknown-unit'
}
