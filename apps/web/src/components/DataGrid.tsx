import type { TickerData } from '@pojie/shared'

interface DataGridProps {
  data: TickerData | null
}

function formatVolume(vol: number): string {
  if (vol >= 1_000_000) return `${(vol / 1_000_000).toFixed(2)}M`
  if (vol >= 1_000) return `${(vol / 1_000).toFixed(2)}K`
  return vol.toLocaleString()
}

export function DataGrid({ data }: DataGridProps) {
  if (!data) return null

  const sym = data.currency === 'USD' ? '$' : 'RM'
  const decimals = data.currency === 'USD' ? 2 : 3

  const changeColor = data.change >= 0 ? 'text-emerald-500 dark:text-emerald-400' : 'text-red-500 dark:text-red-400'
  const rsi = data.technicals?.rsi14

  return (
    <div className="space-y-2 sm:space-y-3">
      {/* Price header */}
      <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-lg p-3 sm:p-4">
        <div className="flex items-baseline justify-between">
          <div>
            <div className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100">{sym}{data.price.toFixed(decimals)}</div>
            <div className={`text-xs sm:text-sm font-semibold ${changeColor}`}>
              {data.change >= 0 ? '+' : ''}{data.change.toFixed(decimals)} ({data.changePercent})
            </div>
          </div>
          <div className="text-right">
            <div className="text-[10px] text-slate-500">Mkt Cap</div>
            <div className="text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300">{sym}{data.marketCap.toFixed(2)}M</div>
          </div>
        </div>
        {/* OHLV row */}
        <div className="flex justify-between text-[10px] text-slate-500 mt-2 sm:mt-3 pt-2 border-t border-gray-200 dark:border-slate-800">
          <span>O: {data.open.toFixed(decimals)}</span>
          <span>H: <span className="text-emerald-600 dark:text-emerald-500">{data.high.toFixed(decimals)}</span></span>
          <span>L: <span className="text-red-500 dark:text-red-400">{data.low.toFixed(decimals)}</span></span>
          <span>Vol: {formatVolume(data.volume)}</span>
        </div>
      </div>

      {/* Key metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <MetricCard label="PE" value={data.pe.toFixed(1)} />
        <MetricCard label="EPS" value={`${data.eps}`} />
        <MetricCard label="DY" value={`${data.dy}%`} color={data.dy >= 3 ? 'text-emerald-600 dark:text-emerald-400' : undefined} />
        <MetricCard label="ROE" value={`${data.roe}%`} color={data.roe >= 15 ? 'text-emerald-600 dark:text-emerald-400' : undefined} />
      </div>

      {/* RSI + 52w range */}
      <div className="flex justify-between items-center text-xs px-1">
        <span className="text-slate-500">
          52w: <span className="text-slate-700 dark:text-slate-300">{data.week52}</span>
        </span>
        {rsi != null && rsi > 0 && (
          <span className={`font-semibold ${rsi < 40 ? 'text-emerald-600 dark:text-emerald-400' : rsi > 70 ? 'text-red-500 dark:text-red-400' : 'text-yellow-500 dark:text-yellow-400'}`}>
            RSI: {rsi.toFixed(1)} ({data.technicals?.rsiSignal})
          </span>
        )}
      </div>
    </div>
  )
}

function MetricCard({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-lg p-2.5 text-center">
      <div className="text-[10px] text-slate-500 uppercase tracking-wider mb-0.5">{label}</div>
      <div className={`text-sm font-bold ${color || 'text-slate-900 dark:text-slate-100'}`}>{value}</div>
    </div>
  )
}
