import { prisma, isUniqueViolation } from "./prisma";
import { slugifyTitle, slugSuffixBase, SLUG_PATTERN, SLUG_MAX_LENGTH } from "./slugs";

const MAX_LENGTHS = {
  title: 200,
  excerpt: 500,
  content: 50000,
  tag: 30,
  tags: 10,
};

function readString(raw, label, errors, { required = false } = {}) {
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

function parseIsPublic(raw, errors) {
  if (raw === undefined) {
    return undefined;
  }
  if (typeof raw === "boolean") {
    return raw;
  }
  if (typeof raw === "string") {
    const normalized = raw.trim().toLowerCase();
    if (normalized === "true") {
      return true;
    }
    if (normalized === "false") {
      return false;
    }
  }
  errors.isPublic = "isPublic must be a boolean.";
  return undefined;
}

function normalizeTags(value) {
  if (value === undefined || value === null) {
    return { tags: [] };
  }
  if (!Array.isArray(value)) {
    return { error: "Tags must be a list of strings." };
  }
  const tags = [];
  for (const raw of value) {
    if (typeof raw !== "string") {
      return { error: "Tags must be a list of strings." };
    }
    const tag = raw.trim();
    if (!tag) {
      continue;
    }
    if (tag.length > MAX_LENGTHS.tag) {
      return {
        error: `Each tag must be at most ${MAX_LENGTHS.tag} characters.`,
      };
    }
    if (!tags.includes(tag)) {
      tags.push(tag);
    }
    if (tags.length > MAX_LENGTHS.tags) {
      return { error: `At most ${MAX_LENGTHS.tags} tags are allowed.` };
    }
  }
  return { tags };
}

function validateBlogInput(body) {
  const errors = {};
  const title = readString(body.title, "Title", errors, { required: true });
  if (title) {
    checkLength(title, "Title", errors, MAX_LENGTHS.title);
  }
  const slug = readString(body.slug, "Slug", errors).toLowerCase();
  if (slug && !errors.slug) {
    checkLength(slug, "Slug", errors, SLUG_MAX_LENGTH);
    if (!errors.slug && !SLUG_PATTERN.test(slug)) {
      errors.slug =
        "Slug may only contain lowercase letters, numbers, and hyphens.";
    }
  }
  const excerpt = readString(body.excerpt, "Excerpt", errors);
  if (excerpt) {
    checkLength(excerpt, "Excerpt", errors, MAX_LENGTHS.excerpt);
  }
  const content = readString(body.content, "Content", errors, {
    required: true,
  });
  if (content) {
    checkLength(content, "Content", errors, MAX_LENGTHS.content);
  }
  const tagsResult = normalizeTags(body.tags);
  if (tagsResult.error) {
    errors.tags = tagsResult.error;
  }
  const isPublicRaw = parseIsPublic(body.isPublic, errors);
  const isPublic = isPublicRaw === undefined ? true : isPublicRaw;
  return {
    errors,
    fields: { title, slug, excerpt, content },
    isPublic,
    tags: tagsResult.tags ?? [],
  };
}

function validateBlogUpdate(body) {
  const patch = {};
  const errors = {};
  let hasAny = false;

  if (body.title !== undefined) {
    hasAny = true;
    const title = readString(body.title, "Title", errors, { required: true });
    if (title) {
      checkLength(title, "Title", errors, MAX_LENGTHS.title);
    }
    if (!errors.title && title) {
      patch.title = title;
    }
  }
  if (body.slug !== undefined) {
    hasAny = true;
    const slug = readString(body.slug, "Slug", errors).toLowerCase();
    if (slug && !errors.slug) {
      checkLength(slug, "Slug", errors, SLUG_MAX_LENGTH);
      if (!errors.slug && !SLUG_PATTERN.test(slug)) {
        errors.slug =
          "Slug may only contain lowercase letters, numbers, and hyphens.";
      } else if (!errors.slug) {
        patch.slug = slug;
      }
    }
  }
  if (body.excerpt !== undefined) {
    hasAny = true;
    const excerpt = readString(body.excerpt, "Excerpt", errors);
    if (excerpt) {
      checkLength(excerpt, "Excerpt", errors, MAX_LENGTHS.excerpt);
    }
    if (!errors.excerpt) {
      patch.excerpt = excerpt;
    }
  }
  if (body.content !== undefined) {
    hasAny = true;
    const content = readString(body.content, "Content", errors, {
      required: true,
    });
    if (content) {
      checkLength(content, "Content", errors, MAX_LENGTHS.content);
    }
    if (!errors.content && content) {
      patch.content = content;
    }
  }
  if (body.tags !== undefined) {
    hasAny = true;
    const tagsResult = normalizeTags(body.tags);
    if (tagsResult.error) {
      errors.tags = tagsResult.error;
    } else {
      patch.tags = tagsResult.tags;
    }
  }
  const isPublic = parseIsPublic(body.isPublic, errors);
  if (body.isPublic !== undefined) {
    hasAny = true;
    if (isPublic !== undefined) {
      patch.isPublic = isPublic;
    }
  }
  if (!hasAny) {
    errors.form = "Provide at least one field to update.";
  }
  return { errors, patch };
}

// The slug unique index is the source of truth: try the insert, and on a
// unique-constraint race retry with the next suffix (base, base-2, ...).
// This stays correct under concurrent admin writes.
async function createBlogPost(fields, tags, isPublic) {
  const base = slugifyTitle(fields.slug || fields.title);
  const suffixBase = slugSuffixBase(base);
  for (let n = 1; ; n++) {
    const slug = n === 1 ? base : `${suffixBase}-${n}`;
    try {
      return await prisma.blogPost.create({
        data: {
          slug,
          title: fields.title,
          excerpt: fields.excerpt,
          content: fields.content,
          tags,
          isPublic,
        },
      });
    } catch (error) {
      if (!isUniqueViolation(error) || n >= 20) {
        throw error;
      }
    }
  }
}

async function updateBlogPost(id, patch) {
  const current = await prisma.blogPost.findUnique({ where: { id } });
  if (!current) {
    return null;
  }
  const data = { ...patch, updatedAt: new Date() };
  if (patch.slug && patch.slug !== current.slug) {
    const suffixBase = slugSuffixBase(patch.slug);
    for (let n = 1; ; n++) {
      const candidate = n === 1 ? patch.slug : `${suffixBase}-${n}`;
      try {
        return await prisma.blogPost.update({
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
  return prisma.blogPost.update({ where: { id }, data });
}

async function deleteBlogPost(id) {
  try {
    await prisma.blogPost.delete({ where: { id } });
    return true;
  } catch (error) {
    if (error?.code === "P2025") {
      return false;
    }
    throw error;
  }
}

async function listBlogPosts({ publicOnly }) {
  return prisma.blogPost.findMany({
    where: publicOnly ? { isPublic: true } : undefined,
    orderBy: { createdAt: "desc" },
  });
}

export {
  createBlogPost,
  deleteBlogPost,
  listBlogPosts,
  updateBlogPost,
  validateBlogInput,
  validateBlogUpdate,
};
