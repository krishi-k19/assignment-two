import { Suspense } from "react";
import { connection } from "next/server";
import { isAuthorizedFromHeaders } from "@/lib/auth";
import AdminGate from "@/components/AdminGate";
import AdminNavLinks from "@/components/AdminNavLinks";
import ProjectAdmin from "@/components/ProjectAdmin";

export const metadata = {
  title: "Project Admin",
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
  return <ProjectAdmin />;
}

export default function AdminProjectsPage() {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">
          Project Admin
        </h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          Create, edit, and delete the projects shown on the public site.
        </p>
        <AdminNavLinks activeHref="/admin/projects" />
      </div>
      <Suspense fallback={<AdminFallback />}>
        <AdminContent />
      </Suspense>
    </div>
  );
}
