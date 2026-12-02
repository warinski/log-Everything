export default function DashboardLoading() {
  return (
    <div className="max-w-5xl mx-auto space-y-4 sm:space-y-6 flex flex-col h-[calc(100vh-5rem)] sm:h-[calc(100vh-7rem)] px-2 sm:px-4 animate-pulse">
      <div className="shrink-0 space-y-3 sm:space-y-4">
        <div className="h-6 w-40 rounded-lg bg-gray-100/70 dark:bg-gray-800/15" />

        <div className="bg-white dark:bg-gray-900/30 border border-gray-100/80 dark:border-gray-800/30 rounded-2xl p-3 sm:p-4 flex flex-col sm:flex-row gap-3">
          <div className="h-10 flex-1 rounded-xl bg-slate-50/80 dark:bg-gray-800/10" />
          <div className="h-10 w-full sm:w-48 rounded-xl bg-slate-50/80 dark:bg-gray-800/10" />
        </div>

        <div className="h-4 w-28 rounded bg-slate-50/80 dark:bg-gray-800/10" />
      </div>

      <div className="flex-1 overflow-hidden space-y-3 sm:space-y-4">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div
            key={idx}
            className="bg-white dark:bg-gray-900/30 border border-gray-100/80 dark:border-gray-800/30 rounded-2xl p-4 sm:p-5 space-y-3"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="h-5 w-48 rounded bg-gray-100/60 dark:bg-gray-800/15" />
              <div className="h-5 w-20 rounded-full bg-slate-50/80 dark:bg-gray-800/10" />
            </div>
            <div className="h-4 w-3/4 rounded bg-slate-50/70 dark:bg-gray-800/10" />
            <div className="flex gap-2 pt-1">
              <div className="h-6 w-16 rounded-full bg-slate-50/70 dark:bg-gray-800/10" />
              <div className="h-6 w-20 rounded-full bg-slate-50/70 dark:bg-gray-800/10" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}