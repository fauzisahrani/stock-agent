interface ShariahBannerProps {
  shariah: boolean | null
}

export function ShariahBanner({ shariah }: ShariahBannerProps) {
  if (shariah === null) return null

  return (
    <div className={`w-full py-2 px-4 text-center font-semibold text-sm ${
      shariah
        ? 'bg-emerald-50 dark:bg-emerald-900/50 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800'
        : 'bg-red-50 dark:bg-red-900/50 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800'
    } rounded-lg`}>
      {shariah ? 'SHARIAH COMPLIANT' : 'NON-SHARIAH COMPLIANT'}
    </div>
  )
}
