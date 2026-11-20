import { Suspense } from "react";
import { connection } from "next/server";
import { isAuthorizedFromHeaders } from "@/lib/auth";
import AdminGate from "@/components/AdminGate";
import AdminNavLinks from "@/components/AdminNavLinks";
import ContactAdmin from "@/components/ContactAdmin";

export const metadata = {
  title: "Contact Admin",
};

function AdminFallback() {
  return (
    <p className="text-sm text-zinc-600 dark:text-zinc-400">Loading...</p>
  );
}

async function AdminContent() {
  await connection();
  const authorized = await isAuthorizedFromHeaders();
  if (!authorized) {
    return <AdminGate />;
  }
  return <ContactAdmin />;
}

export default function AdminContactsPage() {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">
          Contact Admin
        </h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          Review, edit, and delete messages submitted through the public
          forms.
        </p>
        <AdminNavLinks activeHref="/admin/contacts" />
      </div>
      <Suspense fallback={<AdminFallback />}>
        <AdminContent />
      </Suspense>
    </div>
  );
}
