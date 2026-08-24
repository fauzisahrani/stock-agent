'use client'

import { useState, useCallback, useRef } from 'react'
import type { TickerData, Verdict, SSEEvent, Market } from '@pojie/shared'

interface AnalysisState {
  status: 'idle' | 'loading' | 'streaming' | 'done' | 'blocked' | 'error'
  metadata: TickerData | null
  streamedText: string
  verdict: Verdict | null
  error: string | null
  blockedReason: string | null
}

const initialState: AnalysisState = {
  status: 'idle',
  metadata: null,
  streamedText: '',
  verdict: null,
  error: null,
  blockedReason: null,
}

export function useAnalysis() {
  const [state, setState] = useState<AnalysisState>(initialState)
  const abortRef = useRef<AbortController | null>(null)

  const analyze = useCallback((ticker: string, owned: boolean = false, market: Market = 'bursa') => {
    if (abortRef.current) {
      abortRef.current.abort()
    }

    const controller = new AbortController()
    abortRef.current = controller

    setState({ ...initialState, status: 'loading' })

    // Connect directly to Hono server — Next.js rewrites proxy buffers SSE responses
    const apiBase = typeof window !== 'undefined'
      ? `http://${window.location.hostname}:3001`
      : ''
    const eventSource = new EventSource(`${apiBase}/api/analyze/${encodeURIComponent(ticker)}?owned=${owned}&market=${market}`)

    eventSource.onmessage = (event) => {
      if (controller.signal.aborted) {
        eventSource.close()
        return
      }

      try {
        const parsed: SSEEvent = JSON.parse(event.data)

        switch (parsed.type) {
          case 'metadata':
            setState(prev => ({ ...prev, status: 'streaming', metadata: parsed.data }))
            break
          case 'chunk':
            setState(prev => ({ ...prev, streamedText: prev.streamedText + parsed.text }))
            break
          case 'verdict':
            setState(prev => ({ ...prev, status: 'done', verdict: parsed.data }))
            eventSource.close()
            break
          case 'blocked':
            setState(prev => ({ ...prev, status: 'blocked', blockedReason: parsed.reason }))
            eventSource.close()
            break
          case 'error':
            setState(prev => ({ ...prev, status: 'error', error: parsed.message }))
            eventSource.close()
            break
        }
      } catch {
        // ignore parse errors
      }
    }

    eventSource.onerror = () => {
      // Stream closes after verdict/blocked/error — don't treat as error if already resolved
      setState(prev => {
        if (prev.status === 'done' || prev.status === 'blocked' || prev.status === 'error') {
          return prev // already handled, ignore disconnect
        }
        if (!controller.signal.aborted) {
          return { ...prev, status: 'error', error: 'Connection lost' }
        }
        return prev
      })
      eventSource.close()
    }

    controller.signal.addEventListener('abort', () => {
      eventSource.close()
    })
  }, [])

  const reset = useCallback(() => {
    if (abortRef.current) abortRef.current.abort()
    setState(initialState)
  }, [])

  return { ...state, analyze, reset }
}
