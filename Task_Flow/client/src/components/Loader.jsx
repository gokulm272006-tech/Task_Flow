const Loader = ({ label = 'Loading...', fullScreen = false }) => {
  const wrapperClasses = fullScreen
    ? 'flex min-h-screen flex-col items-center justify-center gap-3 bg-slate-50 dark:bg-slate-950'
    : 'flex flex-col items-center justify-center gap-2 py-8';

  return (
    <div className={wrapperClasses} role="status" aria-live="polite">
      <div className="h-8 w-8 animate-spin rounded-full border-3 border-slate-200 border-t-indigo-600 dark:border-slate-700 dark:border-t-indigo-400" />
      {label && (
        <span className="text-sm font-medium text-slate-600 dark:text-slate-300">
          {label}
        </span>
      )}
    </div>
  );
};

export default Loader;
