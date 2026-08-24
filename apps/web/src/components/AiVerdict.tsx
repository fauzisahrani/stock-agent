'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import type { Verdict } from '@pojie/shared'

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  const handleCopy = useCallback(async () => {
    await navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }, [text])

  return (
    <button onClick={handleCopy} className="p-1 rounded hover:bg-gray-200 dark:hover:bg-slate-700 transition-colors" title="Copy analysis">
      {copied ? (
        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-3.5 h-3.5 text-emerald-500">
          <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
        </svg>
      ) : (
        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-3.5 h-3.5 text-slate-400">
          <path strokeLinecap="round" strokeLinejoin="round" d="M15.666 3.888A2.25 2.25 0 0013.5 2.25h-3c-1.03 0-1.9.693-2.166 1.638m7.332 0c.055.194.084.4.084.612v0a.75.75 0 01-.75.75H9.75a.75.75 0 01-.75-.75v0c0-.212.03-.418.084-.612m7.332 0c.646.049 1.288.11 1.927.184 1.1.128 1.907 1.077 1.907 2.185V19.5a2.25 2.25 0 01-2.25 2.25H6.75A2.25 2.25 0 014.5 19.5V6.257c0-1.108.806-2.057 1.907-2.185a48.208 48.208 0 011.927-.184" />
        </svg>
      )}
    </button>
  )
}

interface AiVerdictProps {
  status: 'idle' | 'loading' | 'streaming' | 'done' | 'blocked' | 'error'
  streamedText: string
  error: string | null
  verdict: Verdict | null
  ticker: string | null
}

const decisionConfig: Record<string, { bg: string; border: string; text: string; icon: string; label: string }> = {
  BUY:       { bg: 'bg-emerald-50 dark:bg-emerald-950/40', border: 'border-emerald-500', text: 'text-emerald-600 dark:text-emerald-400', icon: '\u2191', label: 'BUY' },
  'BUY MORE': { bg: 'bg-emerald-50 dark:bg-emerald-950/40', border: 'border-emerald-500', text: 'text-emerald-600 dark:text-emerald-400', icon: '\u21C8', label: 'BUY MORE' },
  HOLD:      { bg: 'bg-amber-50 dark:bg-amber-950/30', border: 'border-amber-500', text: 'text-amber-600 dark:text-amber-400', icon: '\u2194', label: 'HOLD' },
  SELL:      { bg: 'bg-red-50 dark:bg-red-950/30', border: 'border-red-500', text: 'text-red-600 dark:text-red-400', icon: '\u2193', label: 'SELL' },
  SKIP:      { bg: 'bg-slate-100 dark:bg-slate-800', border: 'border-slate-400 dark:border-slate-600', text: 'text-slate-600 dark:text-slate-400', icon: '\u2192', label: 'SKIP' },
}

function DecisionCard({ verdict, ticker }: { verdict: Verdict; ticker: string | null }) {
  const config = decisionConfig[verdict.decision] || decisionConfig.SKIP

  return (
    <div className={`${config.bg} border-2 ${config.border} rounded-xl p-3 sm:p-4 space-y-3`}>
      {/* Decision badge */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className={`w-12 h-12 rounded-xl ${config.border} border-2 flex items-center justify-center text-2xl ${config.text}`}>
            {config.icon}
          </div>
          <div>
            <div className={`text-2xl font-bold ${config.text} tracking-wide`}>{config.label}</div>
            {ticker && <div className="text-xs text-slate-500">{ticker}</div>}
          </div>
        </div>
        {/* Sentiment pill */}
        <div className={`px-2.5 py-1 rounded-full text-[10px] font-semibold uppercase tracking-wider ${
          verdict.sentiment === 'Positive' ? 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-400' :
          verdict.sentiment === 'Negative' ? 'bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-400' :
          'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-400'
        }`}>
          {verdict.sentiment}
        </div>
      </div>

      {/* Rationale */}
      <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">{verdict.rationale}</p>

      {/* Position sizing row */}
      {(verdict.lots || verdict.totalCost) && (
        <div className="flex gap-3">
          {verdict.lots && (
            <div className="flex-1 bg-white dark:bg-slate-900 rounded-lg p-2.5 text-center border border-gray-200 dark:border-slate-700">
              <div className="text-[10px] text-slate-400 uppercase tracking-wider">Lots</div>
              <div className="text-lg font-bold text-slate-800 dark:text-slate-100">{verdict.lots}</div>
            </div>
          )}
          {verdict.totalCost && (
            <div className="flex-1 bg-white dark:bg-slate-900 rounded-lg p-2.5 text-center border border-gray-200 dark:border-slate-700">
              <div className="text-[10px] text-slate-400 uppercase tracking-wider">Total Cost</div>
              <div className="text-lg font-bold text-slate-800 dark:text-slate-100">RM{verdict.totalCost.toLocaleString()}</div>
            </div>
          )}
          {verdict.rsiSignal && (
            <div className="flex-1 bg-white dark:bg-slate-900 rounded-lg p-2.5 text-center border border-gray-200 dark:border-slate-700">
              <div className="text-[10px] text-slate-400 uppercase tracking-wider">RSI Signal</div>
              <div className={`text-xs font-bold mt-1 ${
                verdict.rsiSignal === 'Potential Entry' ? 'text-emerald-600 dark:text-emerald-400' :
                verdict.rsiSignal === 'High Risk/Overbought' ? 'text-red-600 dark:text-red-400' :
                'text-amber-600 dark:text-amber-400'
              }`}>{verdict.rsiSignal}</div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function AiVerdict({ status, streamedText, error, verdict, ticker }: AiVerdictProps) {
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [streamedText])

  if (status === 'idle') return null

  return (
    <div className="space-y-3">
      {/* Decision card — shown when analysis is complete */}
      {status === 'done' && verdict && (
        <DecisionCard verdict={verdict} ticker={ticker} />
      )}

      {/* Terminal output */}
      <div className="bg-gray-50 dark:bg-slate-950 border border-gray-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="flex items-center gap-2 px-3 py-1.5 bg-gray-100 dark:bg-slate-900 border-b border-gray-200 dark:border-slate-800">
          {/* Traffic light dots */}
          <div className="flex gap-1">
            <div className={`w-2 h-2 rounded-full ${
              status === 'done' ? 'bg-emerald-400' :
              status === 'error' ? 'bg-red-400' :
              'bg-yellow-400 animate-pulse'
            }`} />
            <div className="w-2 h-2 rounded-full bg-gray-300 dark:bg-slate-700" />
            <div className="w-2 h-2 rounded-full bg-gray-300 dark:bg-slate-700" />
          </div>
          <span className="text-[10px] text-slate-400 font-mono ml-1 flex-1">
            {status === 'loading' ? 'Fetching data...' :
             status === 'streaming' ? 'Analyzing...' :
             status === 'done' ? 'Analysis complete' :
             status === 'error' ? 'Error' : ''}
          </span>
          {streamedText && <CopyButton text={streamedText} />}
        </div>
        <div
          ref={scrollRef}
          className="p-3 font-mono text-[11px] sm:text-xs text-emerald-600 dark:text-emerald-400 max-h-[60vh] sm:max-h-96 overflow-y-auto whitespace-pre-wrap leading-relaxed"
        >
          {status === 'loading' && (
            <span className="text-slate-400 dark:text-slate-500">{'> Initializing analysis pipeline...\n> '}<span className="animate-pulse">_</span></span>
          )}
          {streamedText && streamedText}
          {status === 'streaming' && <span className="animate-pulse">_</span>}
          {error && <span className="text-red-500 dark:text-red-400">{`> ERROR: ${error}`}</span>}
        </div>
      </div>
    </div>
  )
}
