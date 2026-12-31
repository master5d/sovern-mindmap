import { canvasCodes, type CanvasCode } from '../types/canvasCodes.js'
export { canvasCodes, type CanvasCode }
export const codeSets: Record<string, readonly CanvasCode[]> = {
  all: canvasCodes,
  thinking: ['question','idea','argument','pro','con','decision','problem','insight','perspective','implication','catalyst'],
  planning: ['aim','intention','need','opportunity','project','process','task','action','activity','status','open issue','closed','future dev','trajectory'],
  people: ['person','group','role','event','location','feedback','story','experience'],
  knowledge: ['note','subject','reference','research','knowledge','example','good practice','list','model','tool','resource','media','platform','metamap','wildcard'],
}

export function isCanvasCode(x: unknown): x is CanvasCode {
  return typeof x === 'string' && (canvasCodes as readonly string[]).includes(x)
}

function prefix(text:string) {
  const match = /^\s*([a-z]+(?:[ _-][a-z]+)?):\s*/i.exec(text)
  const code = match?.[1].toLowerCase().replace(/[_-]/g,' ')
  return match && isCanvasCode(code) ? {code, text:text.slice(match[0].length)} : undefined
}

export function resolveCode(label:string, explicit?:string, fallback?:string): {label:string;metacode:CanvasCode} {
  const marker = prefix(label)
  const metacode = explicit ?? marker?.code ?? fallback ?? 'wildcard'
  if (!isCanvasCode(metacode)) throw Error('Unknown metacode')
  const title = (marker?.text ?? label).trim()
  if (!title) throw Error('Missing topic label')
  return {label:title,metacode}
}

export function matchesTopic(label:string, code:string|undefined, query:string): boolean {
  const marker = prefix(query)
  if (marker && marker.code !== code) return false
  return label.toLowerCase().includes((marker?.text ?? query).trim().toLowerCase())
}
