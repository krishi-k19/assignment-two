const fieldErrorClass = "text-xs text-red-600 dark:text-red-400";
const formErrorClass = "text-sm text-red-600 dark:text-red-400";

const inputClass =
  "w-full rounded-lg border border-zinc-300 bg-transparent px-3 py-2 text-sm outline-none transition-colors focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/40 dark:border-zinc-700 dark:bg-zinc-950 dark:focus:border-emerald-400";

const labelClass = "text-sm font-medium";

const buttonClass =
  "inline-flex w-fit items-center justify-center rounded-full bg-emerald-600 px-5 py-2 text-sm font-medium text-white transition-all hover:bg-emerald-500 hover:shadow-[0_0_18px_rgba(16,185,129,0.35)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 disabled:opacity-50 dark:bg-emerald-500 dark:text-black dark:hover:bg-emerald-400";

const secondaryButtonClass =
  "inline-flex w-fit items-center justify-center rounded-full border border-zinc-300 px-4 py-1.5 text-xs font-medium transition-all hover:border-emerald-500/60 hover:shadow-[0_0_14px_rgba(16,185,129,0.25)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 disabled:opacity-50 dark:border-zinc-700";

const deleteButtonClass =
  "inline-flex w-fit items-center justify-center rounded-full border border-red-300 px-4 py-1.5 text-xs font-medium text-red-700 transition-all hover:border-red-500/60 hover:shadow-[0_0_14px_rgba(239,68,68,0.25)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 disabled:opacity-50 dark:border-red-800 dark:text-red-400";

const cardClass =
  "rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950";

const clickableCardClass =
  "group block rounded-xl border border-zinc-200 bg-white transition-all duration-200 ease-out hover:scale-[1.02] hover:border-emerald-500/60 hover:shadow-[0_0_20px_rgba(16,185,129,0.22)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 motion-reduce:hover:scale-100 dark:border-zinc-800 dark:bg-zinc-950";

const successPanelClass =
  "rounded-lg border border-green-300 bg-green-50 p-4 text-sm text-green-800 dark:border-green-800 dark:bg-green-950 dark:text-green-300";

const dangerPanelClass =
  "flex flex-col items-start gap-2 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-300";

export {
  buttonClass,
  cardClass,
  clickableCardClass,
  dangerPanelClass,
  deleteButtonClass,
  fieldErrorClass,
  formErrorClass,
  inputClass,
  labelClass,
  secondaryButtonClass,
  successPanelClass,
};
