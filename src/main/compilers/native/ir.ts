export type ScalarType = 'int' | 'bool'
export type ArithmeticOperator = '+' | '-' | '*'
export type ComparisonOperator = '==' | '!=' | '<' | '<=' | '>' | '>='

export type TextQuery =
  | { kind: 'length'; control: number }
  | { kind: 'find'; control: number; text: string }
  | { kind: 'equals'; control: number; text: string }

export type NativeValue =
  | TextQuery
  | { kind: 'literal'; value: number }
  | { kind: 'load'; slot: number }
  | { kind: 'call'; name: string }
  | { kind: 'unary'; operator: '-' | '!'; operand: NativeValue }
  | { kind: 'binary'; operator: ArithmeticOperator | ComparisonOperator | '&&' | '||'; left: NativeValue; right: NativeValue }

export type RealExpression =
  | { kind: 'constant'; value: number }
  | { kind: 'parse'; control: number }
  | { kind: 'math'; operation: 'sqrt' | 'sin' | 'cos' | 'tan' | 'atan' | 'log' | 'exp'; arg: RealExpression }
  | { kind: 'operation'; operator: '+' | '-' | '*' | '/' | 'pow'; left: RealExpression; right: RealExpression }

export type ControlText =
  | { kind: 'concat'; parts: Array<string | number> }
  | { kind: 'prefix'; control: number; count: NativeValue }
  | { kind: 'text'; value: string }
  | { kind: 'copy'; control: number }
  | { kind: 'format'; expression: RealExpression }

export type NativeStatement =
  | { kind: 'setText'; control: number; text: ControlText }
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
    font?: import('../../../shared/fontSpec').FontSpec
    align?: number
  }>
}
