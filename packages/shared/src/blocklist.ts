const WORD_TERMS = [
  'forex', 'fx', 'currency pair', 'pip',
  'option', 'call option', 'put option', 'strike price',
  'warrant',
]

const SUFFIX_TERMS = [
  '-wa', '-wb', '-wc', '-wd', '-we', '-wf',
  '-c', '-h',
]

export function isBlocked(input: string): boolean {
  const lower = input.toLowerCase()

  for (const suffix of SUFFIX_TERMS) {
    const regex = new RegExp(`${suffix.replace('-', '\\-')}\\d*$`, 'i')
    if (regex.test(lower)) return true
  }

  for (const term of WORD_TERMS) {
    const regex = new RegExp(`\\b${term}\\b`, 'i')
    if (regex.test(lower)) return true
  }

  return false
}
