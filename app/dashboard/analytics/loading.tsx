export default function AnalyticsLoading() {
  return (
    <div className="p-4 sm:p-6 space-y-6 animate-pulse">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="h-7 w-48 rounded-lg bg-gray-100/70 dark:bg-gray-800/15" />
        <div className="h-9 w-36 rounded-lg bg-slate-50/80 dark:bg-gray-800/10" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div
            key={idx}
            className="h-28 rounded-xl border border-gray-100/80 dark:border-gray-800/30 bg-white dark:bg-gray-900/30 p-4 space-y-3"
          >
            <div className="h-4 w-24 rounded bg-slate-50/80 dark:bg-gray-800/10" />
            <div className="h-7 w-16 rounded bg-gray-100/60 dark:bg-gray-800/15" />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="h-72 rounded-xl border border-gray-100/80 dark:border-gray-800/30 bg-white dark:bg-gray-900/30" />
        <div className="h-72 rounded-xl border border-gray-100/80 dark:border-gray-800/30 bg-white dark:bg-gray-900/30" />
      </div>

      <div className="h-64 rounded-xl border border-gray-100/80 dark:border-gray-800/30 bg-white dark:bg-gray-900/30" />
    </div>
  );
}