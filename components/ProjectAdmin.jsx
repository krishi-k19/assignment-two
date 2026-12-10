"use client";

import { useCallback, useEffect, useState } from "react";
import {
  buttonClass,
  dangerPanelClass,
  deleteButtonClass,
  fieldErrorClass,
  formErrorClass,
  inputClass,
  labelClass,
  secondaryButtonClass,
} from "./ui";

function emptyDraft() {
  return {
    title: "",
    tagline: "",
    description: "",
    slug: "",
    tech: "",
    repo: "",
    demo: "",
  };
}

function draftFromProject(project) {
  return {
    title: project.title ?? "",
    tagline: project.tagline ?? "",
    description: project.description ?? "",
    slug: project.slug ?? "",
    tech: (project.tech ?? []).join(", "),
    repo: project.repo ?? "",
    demo: project.demo ?? "",
  };
}

export default function ProjectAdmin() {
  const [projects, setProjects] = useState(null);
  const [listError, setListError] = useState("");
  const [editor, setEditor] = useState(null);
  const [status, setStatus] = useState("idle");
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [busyId, setBusyId] = useState(null);

  const fetchProjects = useCallback(async () => {
    const response = await fetch("/api/projects", { cache: "no-store" });
    const body = await response.json();
    if (!response.ok) {
      throw new Error(body.error ?? "Could not load projects.");
    }
    return Array.isArray(body.projects) ? body.projects : [];
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchProjects()
      .then((loaded) => {
        if (!cancelled) {
          setProjects(loaded);
          setListError("");
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setListError(error?.message || "Network error. Could not load projects.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [fetchProjects]);

  const refreshProjects = useCallback(async () => {
    try {
      const loaded = await fetchProjects();
      setProjects(loaded);
      setListError("");
    } catch (error) {
      setListError(error?.message || "Network error. Could not load projects.");
    }
  }, [fetchProjects]);

  function openNew() {
    setEditor({ mode: "new", draft: emptyDraft() });
    setFieldErrors({});
    setFormError("");
  }

  function openEdit(project) {
    setEditor({ mode: "edit", id: project.id, draft: draftFromProject(project) });
    setFieldErrors({});
    setFormError("");
  }

  function closeEditor() {
    setEditor(null);
    setFieldErrors({});
    setFormError("");
  }

  function updateDraft(key, value) {
    setEditor((current) => ({
      ...current,
      draft: { ...current.draft, [key]: value },
    }));
  }

  async function handleSave(event) {
    event.preventDefault();
    if (!editor) {
      return;
    }
    setStatus("saving");
    setFieldErrors({});
    setFormError("");
    const draft = editor.draft;
    const payload = {
      title: draft.title,
      tagline: draft.tagline,
      description: draft.description,
      slug: draft.slug,
      tech: draft.tech
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
      repo: draft.repo,
      demo: draft.demo,
    };
    try {
      const response = await fetch(
        editor.mode === "new" ? "/api/projects" : `/api/projects/${editor.id}`,
        {
          method: editor.mode === "new" ? "POST" : "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      const body = await response.json();
      if (response.status === 201 || response.status === 200) {
        setEditor(null);
        setStatus("idle");
        await refreshProjects();
        return;
      }
      if (response.status === 400) {
        setFieldErrors(body.errors ?? {});
        setFormError(body.error ?? "");
        setStatus("idle");
        return;
      }
      setFormError(body.error ?? "Something went wrong. Please try again.");
      setStatus("idle");
    } catch {
      setFormError("Network error. Please try again.");
      setStatus("idle");
    }
  }

  async function handleDelete(project) {
    if (!window.confirm(`Delete "${project.title}"? This cannot be undone.`)) {
      return;
    }
    setBusyId(project.id);
    try {
      const response = await fetch(`/api/projects/${project.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const body = await response.json();
        setListError(body.error ?? "Could not delete the project.");
        return;
      }
      // Never leave a draft editor pointed at a deleted row.
      if (editor?.mode === "edit" && editor.id === project.id) {
        closeEditor();
      }
      await refreshProjects();
    } catch {
      setListError("Network error. Could not delete the project.");
    } finally {
      setBusyId(null);
    }
  }

  if (projects === null) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Loading projects...
        </p>
        {listError && <p className={fieldErrorClass}>{listError}</p>}
      </div>
    );
  }

  if (editor) {
    const isEdit = editor.mode === "edit";
    return (
      <>
        {listError && (
          <div className={dangerPanelClass}>
            <p>{listError}</p>
          </div>
        )}
        <form
          onSubmit={handleSave}
          className="flex flex-col gap-4 rounded-lg border border-zinc-200 p-6 dark:border-zinc-800"
        >
          <h2 className="text-lg font-semibold">
            {isEdit ? "Edit project" : "New project"}
          </h2>
        <div className="flex flex-col gap-1">
          <label htmlFor="project-title" className={labelClass}>
            Title
          </label>
          <input
            id="project-title"
            type="text"
            required
            value={editor.draft.title}
            onChange={(event) => updateDraft("title", event.target.value)}
            className={inputClass}
          />
          {fieldErrors.title && (
            <p className={fieldErrorClass}>{fieldErrors.title}</p>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="project-slug" className={labelClass}>
            Slug
          </label>
          <input
            id="project-slug"
            type="text"
            placeholder="auto-generated from the title"
            value={editor.draft.slug}
            onChange={(event) => updateDraft("slug", event.target.value)}
            className={inputClass}
          />
          {fieldErrors.slug && <p className={fieldErrorClass}>{fieldErrors.slug}</p>}
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="project-tagline" className={labelClass}>
            Tagline
          </label>
          <input
            id="project-tagline"
            type="text"
            required
            value={editor.draft.tagline}
            onChange={(event) => updateDraft("tagline", event.target.value)}
            className={inputClass}
          />
          {fieldErrors.tagline && (
            <p className={fieldErrorClass}>{fieldErrors.tagline}</p>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="project-description" className={labelClass}>
            Description
          </label>
          <textarea
            id="project-description"
            rows={5}
            required
            value={editor.draft.description}
            onChange={(event) => updateDraft("description", event.target.value)}
            className={inputClass}
          />
          {fieldErrors.description && (
            <p className={fieldErrorClass}>{fieldErrors.description}</p>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="project-tech" className={labelClass}>
            Tech (comma-separated)
          </label>
          <input
            id="project-tech"
            type="text"
            placeholder="Python, JSON, CLI"
            value={editor.draft.tech}
            onChange={(event) => updateDraft("tech", event.target.value)}
            className={inputClass}
          />
          {fieldErrors.tech && <p className={fieldErrorClass}>{fieldErrors.tech}</p>}
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="project-repo" className={labelClass}>
            Repo URL (optional)
          </label>
          <input
            id="project-repo"
            type="text"
            placeholder="https://github.com/…"
            value={editor.draft.repo}
            onChange={(event) => updateDraft("repo", event.target.value)}
            className={inputClass}
          />
          {fieldErrors.repo && <p className={fieldErrorClass}>{fieldErrors.repo}</p>}
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="project-demo" className={labelClass}>
            Demo URL (optional)
          </label>
          <input
            id="project-demo"
            type="text"
            placeholder="https://…"
            value={editor.draft.demo}
            onChange={(event) => updateDraft("demo", event.target.value)}
            className={inputClass}
          />
          {fieldErrors.demo && <p className={fieldErrorClass}>{fieldErrors.demo}</p>}
        </div>
        {formError && <p className={formErrorClass}>{formError}</p>}
        <div className="flex gap-3">
          <button
            type="submit"
            disabled={status === "saving"}
            className={buttonClass}
          >
            {status === "saving"
              ? "Saving..."
              : isEdit
                ? "Save changes"
                : "Create project"}
          </button>
          <button
            type="button"
            onClick={closeEditor}
            disabled={status === "saving"}
            className={secondaryButtonClass}
          >
            Cancel
          </button>
        </div>
        </form>
      </>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">
          {projects.length} project{projects.length === 1 ? "" : "s"}
        </h2>
        <button type="button" onClick={openNew} className={buttonClass}>
          New project
        </button>
      </div>
      {listError && (
        <div className={dangerPanelClass}>
          <p>{listError}</p>
          <button
            type="button"
            onClick={refreshProjects}
            className={secondaryButtonClass}
          >
            Retry
          </button>
        </div>
      )}
      {projects.length === 0 && (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          No projects yet. Click &quot;New project&quot; to add your first one.
        </p>
      )}
      <ul className="flex flex-col gap-3">
        {projects.map((project) => (
          <li
            key={project.id}
            className="flex flex-col gap-2 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold">{project.title}</span>
              <span className="text-xs text-zinc-500 dark:text-zinc-400">
                /projects/{project.slug}
              </span>
            </div>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              {project.tagline}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => openEdit(project)}
                className={secondaryButtonClass}
              >
                Edit
              </button>
              <button
                type="button"
                onClick={() => handleDelete(project)}
                disabled={busyId === project.id}
                className={deleteButtonClass}
              >
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
