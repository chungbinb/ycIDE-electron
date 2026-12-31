export function codeOnly(line: string, fn: (s: string) => string) {
  return line
    .split(/(“[^”]*(?:”|$)|"[^"]*(?:"|$)|'.*$)/g)
    .map((s, i) => (i % 2 ? s : fn(s)))
    .join('')
}
