import { buttonClass, cardClass } from "./ui";

const descriptionTextClass = "text-sm text-zinc-600 dark:text-zinc-400";

export default function AdminGate() {
  return (
    <div className={`${cardClass} flex flex-col items-start gap-4 p-6`}>
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">Admin sign-in required</h2>
        <p className={descriptionTextClass}>
          This area is protected. Sign in with your admin username and
          password.
        </p>
      </div>
      <a href="/admin/login" className={buttonClass}>
        Sign in
      </a>
    </div>
  );
}
