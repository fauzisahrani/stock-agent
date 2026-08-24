'use client'

import { useState, useEffect } from 'react'
import { getSettings, updateSettings } from '@/lib/api'
import type { Settings } from '@pojie/shared'
import { DEFAULT_SETTINGS } from '@pojie/shared'

export function AsbTracker() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [editing, setEditing] = useState<'myr' | 'usd' | null>(null)
  const [editValue, setEditValue] = useState('')

  useEffect(() => {
    getSettings().then(setSettings).catch(() => {})
  }, [])

  const handleSave = async () => {
    const val = parseFloat(editValue) || 0
    const updated = await updateSettings(
      editing === 'usd'
        ? { capitalUSD: val || settings.capitalUSD }
        : { capital: val || settings.capital }
    )
    setSettings(updated)
    setEditing(null)
  }

  if (editing) {
    const label = editing === 'usd' ? 'Capital (USD)' : 'Capital (MYR)'
    return (
      <div>
        <label className="text-[10px] text-emerald-200 uppercase tracking-wider">{label}</label>
        <input
          type="number"
          value={editValue}
          onChange={(e) => setEditValue(e.target.value)}
          className="w-full mt-1 px-2 py-1.5 bg-emerald-700 border border-emerald-500 rounded text-sm text-white placeholder-emerald-300 focus:outline-none"
          autoFocus
          onKeyDown={(e) => e.key === 'Enter' && handleSave()}
        />
        <div className="flex gap-2 mt-2">
          <button onClick={() => setEditing(null)} className="flex-1 py-1 bg-emerald-700 text-emerald-200 rounded text-xs">Cancel</button>
          <button onClick={handleSave} className="flex-1 py-1 bg-white text-emerald-700 rounded text-xs font-semibold">Save</button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <button onClick={() => { setEditValue(settings.capital.toString()); setEditing('myr') }} className="w-full text-left">
        <div className="text-[10px] text-emerald-200 uppercase tracking-wider">Bursa Capital</div>
        <div className="text-lg font-bold text-white">RM{settings.capital.toLocaleString()}</div>
      </button>
      <div className="border-t border-emerald-500/30" />
      <button onClick={() => { setEditValue((settings.capitalUSD ?? 5000).toString()); setEditing('usd') }} className="w-full text-left">
        <div className="text-[10px] text-emerald-200 uppercase tracking-wider">US Capital</div>
        <div className="text-lg font-bold text-white">${(settings.capitalUSD ?? 5000).toLocaleString()}</div>
      </button>
    </div>
  )
}
