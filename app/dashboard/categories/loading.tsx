export default function CategoriesLoading() {
  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-6 animate-pulse">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="space-y-2">
          <div className="h-7 w-56 rounded-lg bg-gray-100/70 dark:bg-gray-800/15" />
          <div className="h-4 w-72 rounded bg-slate-50/70 dark:bg-gray-800/10" />
        </div>
        <div className="h-10 w-36 rounded-xl bg-gray-100/60 dark:bg-gray-800/15" />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {Array.from({ length: 6 }).map((_, idx) => (
          <div
            key={idx}
            className="bg-white dark:bg-gray-900/30 border border-gray-100/80 dark:border-gray-800/30 rounded-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-slate-50/80 dark:bg-gray-800/10" />
                <div className="h-5 w-28 rounded bg-gray-100/60 dark:bg-gray-800/15" />
              </div>
              <div className="h-6 w-14 rounded-md bg-slate-50/70 dark:bg-gray-800/10" />
            </div>

            <div className="space-y-2">
              <div className="h-3.5 w-24 rounded bg-slate-50/70 dark:bg-gray-800/10" />
              <div className="flex flex-wrap gap-1.5">
                <div className="h-6 w-16 rounded-md bg-slate-50/70 dark:bg-gray-800/10" />
                <div className="h-6 w-20 rounded-md bg-slate-50/70 dark:bg-gray-800/10" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}