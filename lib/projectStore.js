import path from "path";
import { nextId, readJsonArray, writeJsonArrayAtomic } from "./jsonStore";
import { slugifyTitle, uniqueSlug } from "./blogStore";

export const PROJECTS_PATH = path.join(process.cwd(), "data", "projects.json");

const MAX_LENGTHS = {
  title: 200,
  tagline: 300,
  description: 10000,
  techItem: 60,
  techCount: 10,
  slug: 80,
};
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const URL_PATTERN = /^https?:\/\/\S+\.\S+/i;

function readTrimmed(raw, label, errors, { required = false } = {}) {
  if (raw === undefined || raw === null) {
    if (required) {
      errors[label.toLowerCase()] = `${label} is required.`;
    }
    return "";
  }
  if (typeof raw !== "string") {
    errors[label.toLowerCase()] = `${label} must be a string.`;
    return "";
  }
  const value = raw.trim();
  if (!value && required) {
    errors[label.toLowerCase()] = `${label} is required.`;
    return "";
  }
  return value;
}

function checkLength(value, label, errors, max) {
  if (value.length > max) {
    errors[label.toLowerCase()] = `${label} must be at most ${max} characters.`;
  }
}

function checkUrl(value, label, errors) {
  if (value && !URL_PATTERN.test(value)) {
    errors[label.toLowerCase()] =
      `${label} must be a valid http(s) URL.`;
  }
}

function normalizeTech(value) {
  if (value === undefined || value === null) {
    return { tech: [] };
  }
  if (!Array.isArray(value)) {
    return { error: "Tech must be a list of strings." };
  }
  const tech = [];
  for (const raw of value) {
    if (typeof raw !== "string") {
      return { error: "Tech must be a list of strings." };
    }
    const item = raw.trim();
    if (!item) {
      continue;
    }
    if (item.length > MAX_LENGTHS.techItem) {
      return {
        error: `Each tech item must be at most ${MAX_LENGTHS.techItem} characters.`,
      };
    }
    if (!tech.includes(item)) {
      tech.push(item);
    }
    if (tech.length > MAX_LENGTHS.techCount) {
      return { error: `At most ${MAX_LENGTHS.techCount} tech items are allowed.` };
    }
  }
  return { tech };
}

function validateProjectInput(body) {
  const errors = {};
  const title = readTrimmed(body.title, "Title", errors, { required: true });
  if (title) {
    checkLength(title, "Title", errors, MAX_LENGTHS.title);
  }
  const tagline = readTrimmed(body.tagline, "Tagline", errors, {
    required: true,
  });
  if (tagline) {
    checkLength(tagline, "Tagline", errors, MAX_LENGTHS.tagline);
  }
  const description = readTrimmed(body.description, "Description", errors, {
    required: true,
  });
  if (description) {
    checkLength(description, "Description", errors, MAX_LENGTHS.description);
  }
  const slug = readTrimmed(body.slug, "Slug", errors).toLowerCase();
  if (slug && !errors.slug) {
    checkLength(slug, "Slug", errors, MAX_LENGTHS.slug);
    if (!errors.slug && !SLUG_PATTERN.test(slug)) {
      errors.slug =
        "Slug may only contain lowercase letters, numbers, and hyphens.";
    }
  }
  const repo = readTrimmed(body.repo, "Repo", errors);
  if (repo && !errors.repo) {
    checkUrl(repo, "Repo", errors);
  }
  const demo = readTrimmed(body.demo, "Demo", errors);
  if (demo && !errors.demo) {
    checkUrl(demo, "Demo", errors);
  }
  const techResult = normalizeTech(body.tech);
  if (techResult.error) {
    errors.tech = techResult.error;
  }
  return {
    errors,
    fields: { title, tagline, description, slug, repo, demo },
    tech: techResult.tech ?? [],
  };
}

async function listProjects() {
  const projects = await readJsonArray(PROJECTS_PATH);
  return [...projects].sort((a, b) => (Number(a.id) || 0) - (Number(b.id) || 0));
}

async function createProject(fields, tech) {
  const projects = await readJsonArray(PROJECTS_PATH);
  const project = {
    id: nextId(projects),
    slug: uniqueSlug(fields.slug || slugifyTitle(fields.title), projects, null),
    title: fields.title,
    tagline: fields.tagline,
    description: fields.description,
    tech,
    repo: fields.repo,
    demo: fields.demo,
  };
  projects.push(project);
  await writeJsonArrayAtomic(PROJECTS_PATH, projects);
  return project;
}

async function updateProject(id, fields, tech) {
  const projects = await readJsonArray(PROJECTS_PATH);
  const project = projects.find((item) => item.id === id);
  if (!project) {
    return null;
  }
  project.title = fields.title;
  project.tagline = fields.tagline;
  project.description = fields.description;
  project.slug = fields.slug
    ? uniqueSlug(fields.slug, projects, id)
    : project.slug;
  project.tech = tech;
  project.repo = fields.repo;
  project.demo = fields.demo;
  await writeJsonArrayAtomic(PROJECTS_PATH, projects);
  return project;
}

async function deleteProject(id) {
  const projects = await readJsonArray(PROJECTS_PATH);
  const index = projects.findIndex((item) => item.id === id);
  if (index === -1) {
    return false;
  }
  projects.splice(index, 1);
  await writeJsonArrayAtomic(PROJECTS_PATH, projects);
  return true;
}

export {
  createProject,
  deleteProject,
  listProjects,
  updateProject,
  validateProjectInput,
};
