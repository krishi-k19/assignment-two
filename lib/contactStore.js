import { prisma } from "./prisma";

// Domain labels are hostname labels: alphanumerics with inner hyphens.
// "x@y.!" fails because "!" is not a label character.
const DOMAIN_LABEL_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;

// Local part as a dot-atom (RFC 5322 §3.2.3): letters, digits, and the
// standard specials — no leading/trailing/double dots, and no arbitrary
// characters like "a<>@example.com".
const LOCAL_PART_PATTERN = /^[a-zA-Z0-9!#$%&'*+\-/=?^_`{|}~]+(?:\.[a-zA-Z0-9!#$%&'*+\-/=?^_`{|}~]+)*$/;

function isValidContactEmail(value) {
  if (/\s/.test(value)) {
    return false;
  }
  const parts = value.split("@");
  if (parts.length !== 2) {
    return false;
  }
  const [local, domain] = parts;
  if (!LOCAL_PART_PATTERN.test(local)) {
    return false;
  }
  const labels = domain.split(".");
  if (labels.length < 2) {
    return false;
  }
  return labels.every((label) => DOMAIN_LABEL_PATTERN.test(label));
}

function validateTextField(raw, label, errors) {
  if (raw === undefined || raw === null) {
    errors[label.toLowerCase()] = `${label} is required.`;
    return "";
  }
  if (typeof raw !== "string") {
    errors[label.toLowerCase()] = `${label} must be a string.`;
    return "";
  }
  const value = raw.trim();
  if (!value) {
    errors[label.toLowerCase()] = `${label} is required.`;
    return "";
  }
  return value;
}

function validateContactBody(body) {
  const errors = {};
  const name = validateTextField(body.name, "Name", errors);
  let email = "";
  if (body.email === undefined || body.email === null) {
    errors.email = "Email is required.";
  } else if (typeof body.email !== "string") {
    errors.email = "Email must be a string.";
  } else if (body.email.trim() === "") {
    errors.email = "Email is required.";
  } else if (!isValidContactEmail(body.email)) {
    errors.email = "Email must be a valid email address.";
  } else {
    email = body.email;
  }
  const message = validateTextField(body.message, "Message", errors);
  return { errors, fields: { name, email, message } };
}

async function appendContactSubmission(fields) {
  return prisma.contactSubmission.create({
    data: {
      name: fields.name,
      email: fields.email,
      message: fields.message,
    },
  });
}

async function listContactSubmissions() {
  return prisma.contactSubmission.findMany({
    orderBy: { submittedAt: "desc" },
  });
}

async function updateContactSubmission(id, fields) {
  const existing = await prisma.contactSubmission.findUnique({ where: { id } });
  if (!existing) {
    return null;
  }
  return prisma.contactSubmission.update({
    where: { id },
    data: {
      name: fields.name,
      email: fields.email,
      message: fields.message,
      updatedAt: new Date(),
    },
  });
}

async function deleteContactSubmission(id) {
  try {
    await prisma.contactSubmission.delete({ where: { id } });
    return true;
  } catch (error) {
    if (error?.code === "P2025") {
      return false;
    }
    throw error;
  }
}

export {
  appendContactSubmission,
  deleteContactSubmission,
  listContactSubmissions,
  updateContactSubmission,
  validateContactBody,
};
