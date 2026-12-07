export type ScalarType = 'int' | 'bool'
export type ArithmeticOperator = '+' | '-' | '*'
export type ComparisonOperator = '==' | '!=' | '<' | '<=' | '>' | '>='

export type NativeValue =
  | { kind: 'literal'; value: number }
  | { kind: 'load'; slot: number }
  | { kind: 'call'; name: string }
  | { kind: 'unary'; operator: '-' | '!'; operand: NativeValue }
  | { kind: 'binary'; operator: ArithmeticOperator | ComparisonOperator | '&&' | '||'; left: NativeValue; right: NativeValue }

export type NativeStatement =
  | { kind: 'store'; slot: number; value: NativeValue }
  | { kind: 'call'; name: string }
  | { kind: 'trace'; values: Array<{ type: ScalarType; value: NativeValue }> }
  | { kind: 'if'; condition: NativeValue; yes: NativeStatement[]; no: NativeStatement[] }
  | { kind: 'while' | 'do'; condition: NativeValue; body: NativeStatement[] }
  | { kind: 'break' | 'continue' }
  | { kind: 'return'; value: NativeValue }

export interface NativeFunction {
  name: string
  localCount: number
  body: NativeStatement[]
}

export interface NativeProgram {
  entry: string
  functions: NativeFunction[]
  window?: NativeWindow
}

export interface NativeWindow {
  name: string
  title: string
  width: number
  height: number
  controls: Array<{
    name: string
    className: 'BUTTON' | 'STATIC' | 'EDIT'
    text: string
    x: number
    y: number
    width: number
    height: number
    visible: boolean
    disabled: boolean
  }>
}
