import { createHash, randomBytes, randomInt, timingSafeEqual } from "crypto";
import path from "path";
import { extractCookieValue, isAuthorized } from "./auth";
import { nextId, readJsonArray, writeJsonArrayAtomic } from "./jsonStore";

export const GUESTS_PATH = path.join(process.cwd(), "data", "guests.json");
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

function generateGuestName(taken) {
  for (;;) {
    const adjective = ADJECTIVES[randomInt(ADJECTIVES.length)];
    const animal = ANIMALS[randomInt(ANIMALS.length)];
    const number = randomInt(10, 100);
    const name = `${adjective}-${animal}-${number}`;
    if (!taken.has(name)) {
      return name;
    }
  }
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

function findGuestByCredential(guests, credential) {
  if (!credential) {
    return null;
  }
  return (
    guests.find((guest) =>
      hashesInclude(guest.credentialHashes ?? [], credential)
    ) ?? null
  );
}

async function createGuestWithCredentials() {
  const guests = await readJsonArray(GUESTS_PATH);
  const taken = new Set(guests.map((guest) => guest.guestName));
  const token = randomBytes(32).toString("hex");
  const recoveryCode = generateRecoveryCode();
  const guest = {
    ownerId: nextId(guests.map((entry) => ({ id: entry.ownerId }))),
    guestName: generateGuestName(taken),
    credentialHashes: [sha256Hex(token), sha256Hex(recoveryCode)],
    createdAt: new Date().toISOString(),
  };
  guests.push(guest);
  await writeJsonArrayAtomic(GUESTS_PATH, guests);
  return { guest, token, recoveryCode };
}

async function resolveViewer(request) {
  if (isAuthorized(request)) {
    return { isAdmin: true, guest: null };
  }
  const credential = extractCookieValue(
    request.headers.get("cookie"),
    QA_GUEST_COOKIE_NAME
  );
  if (credential) {
    const guests = await readJsonArray(GUESTS_PATH);
    const guest = findGuestByCredential(guests, credential);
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

async function removeGuestByOwnerId(ownerId) {
  const guests = await readJsonArray(GUESTS_PATH);
  const filtered = guests.filter((guest) => guest.ownerId !== ownerId);
  if (filtered.length === guests.length) {
    return false;
  }
  await writeJsonArrayAtomic(GUESTS_PATH, filtered);
  return true;
}

async function reclaimGuest(rawCode) {
  const code = String(rawCode ?? "").trim().toUpperCase();
  if (!code) {
    return null;
  }
  const guests = await readJsonArray(GUESTS_PATH);
  const guest = findGuestByCredential(guests, code);
  return guest
    ? { ownerId: guest.ownerId, guestName: guest.guestName }
    : null;
}

export {
  createGuestWithCredentials,
  guestCookieHeader,
  reclaimGuest,
  removeGuestByOwnerId,
  resolveViewer,
  viewerSummary,
};
