interface NonCompliantOverlayProps {
  reason: string
  onDismiss: () => void
}

export function NonCompliantOverlay({ reason, onDismiss }: NonCompliantOverlayProps) {
  return (
    <div className="fixed inset-0 z-50 bg-red-950/90 flex items-center justify-center p-6">
      <div className="bg-white dark:bg-slate-900 border-2 border-red-500 dark:border-red-600 rounded-2xl p-8 max-w-sm w-full text-center">
        <div className="text-6xl mb-4">&#x26D4;</div>
        <h2 className="text-xl font-bold text-red-500 dark:text-red-400 mb-2">Non-Compliant</h2>
        <p className="text-slate-600 dark:text-slate-400 mb-6">{reason}</p>
        <button
          onClick={onDismiss}
          className="px-6 py-2 bg-gray-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-gray-300 dark:hover:bg-slate-700 transition-colors"
        >
          Dismiss
        </button>
      </div>
    </div>
  )
}
