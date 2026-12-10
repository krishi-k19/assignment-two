import { prisma, isUniqueViolation } from "./prisma";
import { slugifyTitle, slugSuffixBase, SLUG_PATTERN, SLUG_MAX_LENGTH } from "./slugs";

const MAX_LENGTHS = {
  title: 200,
  tagline: 300,
  description: 10000,
  techItem: 60,
  techCount: 10,
};
// Real URL parsing, not a regex on the shape: the string must parse as
// an absolute http(s) URL with a hostname. Raw whitespace anywhere fails
// (WHATWG URL would otherwise silently encode it), invalid ports fail
// ("https://example.com:bad" throws), and non-http schemes fail. Hosts
// without dots ("http://localhost:3000") are valid.
function isValidHttpUrl(value) {
  if (typeof value !== "string" || !value.trim() || /\s/.test(value)) {
    return false;
  }
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return false;
  }
  return url.hostname.length > 0;
}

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
  if (value && !isValidHttpUrl(value)) {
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
    checkLength(slug, "Slug", errors, SLUG_MAX_LENGTH);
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
  return prisma.project.findMany({ orderBy: { id: "asc" } });
}

// Slug unique-index races retry with the next suffix — see blogStore.
async function createProject(fields, tech) {
  const base = slugifyTitle(fields.slug || fields.title);
  const suffixBase = slugSuffixBase(base);
  for (let n = 1; ; n++) {
    const slug = n === 1 ? base : `${suffixBase}-${n}`;
    try {
      return await prisma.project.create({
        data: {
          slug,
          title: fields.title,
          tagline: fields.tagline,
          description: fields.description,
          tech,
          repo: fields.repo,
          demo: fields.demo,
        },
      });
    } catch (error) {
      if (!isUniqueViolation(error) || n >= 20) {
        throw error;
      }
    }
  }
}

async function updateProject(id, fields, tech) {
  const project = await prisma.project.findUnique({ where: { id } });
  if (!project) {
    return null;
  }
  const data = {
    title: fields.title,
    tagline: fields.tagline,
    description: fields.description,
    tech,
    repo: fields.repo,
    demo: fields.demo,
  };
  if (fields.slug && fields.slug !== project.slug) {
    const suffixBase = slugSuffixBase(fields.slug);
    for (let n = 1; ; n++) {
      const candidate = n === 1 ? fields.slug : `${suffixBase}-${n}`;
      try {
        return await prisma.project.update({
          where: { id },
          data: { ...data, slug: candidate },
        });
      } catch (error) {
        if (!isUniqueViolation(error) || n >= 20) {
          throw error;
        }
      }
    }
  }
  return prisma.project.update({ where: { id }, data });
}

async function deleteProject(id) {
  try {
    await prisma.project.delete({ where: { id } });
    return true;
  } catch (error) {
    if (error?.code === "P2025") {
      return false;
    }
    throw error;
  }
}

export {
  createProject,
  deleteProject,
  listProjects,
  updateProject,
  validateProjectInput,
};
