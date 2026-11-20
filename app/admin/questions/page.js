import { Suspense } from "react";
import { connection } from "next/server";
import { isAuthorizedFromHeaders } from "@/lib/auth";
import AdminGate from "@/components/AdminGate";
import AdminNavLinks from "@/components/AdminNavLinks";
import QaAdmin from "@/components/QaAdmin";

export const metadata = {
  title: "Q&A Admin",
};

function AdminFallback() {
  return <p className="text-sm text-zinc-600 dark:text-zinc-400">Loading...</p>;
}

async function AdminContent() {
  await connection();
  const authorized = await isAuthorizedFromHeaders();
  if (!authorized) {
    return <AdminGate />;
  }
  return <QaAdmin />;
}

export default function AdminQuestionsPage() {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Q&amp;A Admin</h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          Moderate community questions and answers. Edit or remove anything that
          violates the house rules.
        </p>
        <AdminNavLinks activeHref="/admin/questions" />
      </div>
      <Suspense fallback={<AdminFallback />}>
        <AdminContent />
      </Suspense>
    </div>
  );
}
