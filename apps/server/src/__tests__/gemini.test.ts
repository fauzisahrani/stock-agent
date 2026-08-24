import { describe, it, expect } from 'vitest'
import { parseVerdict } from '../services/gemini'

describe('parseVerdict', () => {
  it('parses valid BUY verdict from markdown JSON block', () => {
    const text = `> Analysis complete
\`\`\`json
{"decision":"BUY","lots":54,"totalCost":13230,"rationale":"DY beats ASB","sentiment":"Positive","rsiSignal":"Potential Entry"}
\`\`\``
    const result = parseVerdict(text)
    expect(result).toEqual({
      decision: 'BUY',
      lots: 54,
      totalCost: 13230,
      rationale: 'DY beats ASB',
      sentiment: 'Positive',
      rsiSignal: 'Potential Entry',
    })
  })

  it('returns null for text without JSON block', () => {
    expect(parseVerdict('just some text')).toBeNull()
  })

  it('defaults missing fields', () => {
    const text = '```json\n{"decision":"SKIP"}\n```'
    const result = parseVerdict(text)
    expect(result?.decision).toBe('SKIP')
    expect(result?.lots).toBeNull()
    expect(result?.sentiment).toBe('Neutral')
  })

  it('parses HOLD verdict for owned stocks', () => {
    const text = '```json\n{"decision":"HOLD","rationale":"Still solid"}\n```'
    const result = parseVerdict(text)
    expect(result?.decision).toBe('HOLD')
    expect(result?.rationale).toBe('Still solid')
  })

  it('parses SELL verdict for owned stocks', () => {
    const text = '```json\n{"decision":"SELL","rationale":"Overvalued"}\n```'
    const result = parseVerdict(text)
    expect(result?.decision).toBe('SELL')
  })

  it('parses BUY MORE verdict for owned stocks', () => {
    const text = '```json\n{"decision":"BUY MORE","lots":10}\n```'
    const result = parseVerdict(text)
    expect(result?.decision).toBe('BUY MORE')
    expect(result?.lots).toBe(10)
  })

  it('maps unknown decisions to SKIP', () => {
    const text = '```json\n{"decision":"BANANA"}\n```'
    const result = parseVerdict(text)
    expect(result?.decision).toBe('SKIP')
  })
})
