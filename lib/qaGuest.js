import { createHash, randomBytes, randomInt, timingSafeEqual } from "crypto";
import { extractCookieValue, isAuthorized } from "./auth";
import { prisma } from "./prisma";

export const QA_GUEST_COOKIE_NAME = "qa_guest";
const GUEST_COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

const ADJECTIVES = [
  "curious",
  "silver",
  "bold",
  "bright",
  "calm",
  "clever",
  "eager",
  "gentle",
  "golden",
  "happy",
  "keen",
  "lively",
  "mellow",
  "nimble",
  "patient",
  "quiet",
  "brave",
  "swift",
  "tidy",
  "wise",
];

const ANIMALS = [
  "otter",
  "falcon",
  "tiger",
  "panda",
  "lynx",
  "heron",
  "bison",
  "raven",
  "wolf",
  "fox",
  "elk",
  "ibis",
  "orca",
  "puffin",
  "stoat",
  "tapir",
  "wren",
  "yak",
  "ibex",
  "tern",
];

const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

function sha256Hex(value) {
  return createHash("sha256").update(String(value)).digest("hex");
}

function generateRecoveryCode() {
  const group = () => {
    let out = "";
    for (let i = 0; i < 5; i++) {
      out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
    }
    return out;
  };
  return [group(), group(), group(), group()].join("-");
}

function generateGuestName() {
  const adjective = ADJECTIVES[randomInt(ADJECTIVES.length)];
  const animal = ANIMALS[randomInt(ANIMALS.length)];
  const number = randomInt(10, 100);
  return `${adjective}-${animal}-${number}`;
}

function hashesInclude(hashes, credential) {
  const digest = Buffer.from(sha256Hex(credential), "hex");
  return (Array.isArray(hashes) ? hashes : []).some((hash) => {
    try {
      return timingSafeEqual(Buffer.from(String(hash), "hex"), digest);
    } catch {
      return false;
    }
  });
}

// Creates the guest row inside the caller's client (usually a transaction).
// The guestName unique constraint is the source of truth under concurrency:
// a name collision surfaces as P2002 and ABORTS the whole transaction — the
// route's withTransactionRetry then retries from scratch with a fresh name.
// There is deliberately no inner retry loop: it could never succeed inside
// an aborted transaction.
async function createGuestWithCredentials(db = prisma) {
  const token = randomBytes(32).toString("hex");
  const recoveryCode = generateRecoveryCode();
  const guest = await db.guest.create({
    data: {
      guestName: generateGuestName(),
      credentialHashes: [sha256Hex(token), sha256Hex(recoveryCode)],
    },
  });
  return { guest, token, recoveryCode };
}

async function resolveViewer(request, db = prisma) {
  if (isAuthorized(request)) {
    return { isAdmin: true, guest: null };
  }
  const credential = extractCookieValue(
    request.headers.get("cookie"),
    QA_GUEST_COOKIE_NAME
  );
  if (credential) {
    const guest = await db.guest.findFirst({
      where: { credentialHashes: { has: sha256Hex(credential) } },
    });
    if (guest) {
      return {
        isAdmin: false,
        guest: { ownerId: guest.ownerId, guestName: guest.guestName },
      };
    }
  }
  return { isAdmin: false, guest: null };
}

function guestCookieHeader(value) {
  const attributes = [
    `${QA_GUEST_COOKIE_NAME}=${value}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${GUEST_COOKIE_MAX_AGE_SECONDS}`,
  ];
  if (process.env.NODE_ENV === "production") {
    attributes.push("Secure");
  }
  return attributes.join("; ");
}

function viewerSummary(viewer) {
  return {
    isAdmin: Boolean(viewer?.isAdmin),
    ownerId: viewer?.guest?.ownerId ?? null,
    guestName: viewer?.guest?.guestName ?? null,
  };
}

async function reclaimGuest(rawCode, db = prisma) {
  const code = String(rawCode ?? "").trim().toUpperCase();
  if (!code) {
    return null;
  }
  const guest = await db.guest.findFirst({
    where: { credentialHashes: { has: sha256Hex(code) } },
  });
  return guest
    ? { ownerId: guest.ownerId, guestName: guest.guestName }
    : null;
}

export {
  createGuestWithCredentials,
  guestCookieHeader,
  reclaimGuest,
  resolveViewer,
  viewerSummary,
};
