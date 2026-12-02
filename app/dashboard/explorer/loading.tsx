export default function ExplorerLoading() {
  return (
    <div className="p-4 sm:p-6 space-y-5 animate-pulse">
      <div className="h-7 w-44 rounded-lg bg-gray-100/70 dark:bg-gray-800/15" />

      <div className="flex flex-wrap gap-3">
        <div className="h-10 w-64 rounded-lg bg-slate-50/80 dark:bg-gray-800/10" />
        <div className="h-10 w-44 rounded-lg bg-slate-50/80 dark:bg-gray-800/10" />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {Array.from({ length: 6 }).map((_, idx) => (
          <div
            key={idx}
            className="h-32 rounded-xl border border-gray-100/80 dark:border-gray-800/30 bg-white dark:bg-gray-900/30 p-4 space-y-3"
          >
            <div className="h-4 w-32 rounded bg-gray-100/60 dark:bg-gray-800/15" />
            <div className="h-6 w-20 rounded bg-slate-50/80 dark:bg-gray-800/10" />
            <div className="h-3 w-full rounded bg-slate-50/70 dark:bg-gray-800/10" />
          </div>
        ))}
      </div>
    </div>
  );
}