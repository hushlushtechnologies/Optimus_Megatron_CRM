import {
  digestsMatch,
  hashInvitationToken,
  invitationLink,
  INVITATION_TTL_DAYS,
  isInvitationExpired,
  issueInvitationToken,
} from "../src/lib/utils/staff-invitation-token.ts";
import {
  assessPassword,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
} from "../src/lib/utils/staff-password.ts";

/*
 * Invitation tokens and the staff password policy.
 *
 * Both are security boundaries with no database in them, so they can be tested
 * exhaustively here. The things worth pinning:
 *
 *   - a token is never recoverable from what is stored
 *   - two invitations never collide
 *   - an unreadable or missing expiry counts as EXPIRED, not as valid
 *   - the password policy refuses the specific passwords the brief names, and
 *     refuses them through common letter-for-digit substitutions
 *   - the policy refuses a password containing the person's own name or email
 */

let checks = 0;
let failures = 0;

function check(label: string, condition: boolean, detail?: string) {
  checks += 1;
  if (condition) {
    console.log(`ok   ${label}`);
  } else {
    failures += 1;
    console.log(`FAIL ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

/* =========================================================
   TOKENS
========================================================= */

const issued = issueInvitationToken();

check("a token is long enough to be unguessable", issued.token.length >= 40, `${issued.token.length} chars`);

check(
  "a token is URL-safe, so it survives being pasted into a link",
  /^[A-Za-z0-9_-]+$/.test(issued.token),
  issued.token.slice(0, 8) + "…",
);

check("the digest is a full sha-256 in hex", /^[0-9a-f]{64}$/.test(issued.tokenHash));

check("the digest is not the token", issued.tokenHash !== issued.token);

check(
  "the token does not appear inside its own digest",
  !issued.tokenHash.includes(issued.token.slice(0, 12)),
);

check("hashing is deterministic", hashInvitationToken("abc") === hashInvitationToken("abc"));

check("different tokens hash differently", hashInvitationToken("abc") !== hashInvitationToken("abd"));

check(
  "two issued tokens never collide",
  (() => {
    const seen = new Set<string>();
    for (let i = 0; i < 2000; i += 1) seen.add(issueInvitationToken().token);
    return seen.size === 2000;
  })(),
);

check(
  "a one-character difference changes the whole digest",
  (() => {
    const a = hashInvitationToken("token-aaaa");
    const b = hashInvitationToken("token-aaab");
    let same = 0;
    for (let i = 0; i < a.length; i += 1) if (a[i] === b[i]) same += 1;
    // Roughly 1/16 of hex characters match by chance; anything near identical
    // would mean the hash was not doing its job.
    return same < a.length / 2;
  })(),
);

check("digests compare equal to themselves", digestsMatch(issued.tokenHash, issued.tokenHash));
check("different digests do not compare equal", !digestsMatch(hashInvitationToken("a"), hashInvitationToken("b")));
check(
  "a length mismatch is refused rather than throwing",
  digestsMatch("short", issued.tokenHash) === false,
);

/* =========================================================
   EXPIRY
========================================================= */

const now = new Date("2026-06-01T10:00:00Z");

check(
  "an invitation lasts seven days",
  // The 7 is written out rather than read from INVITATION_TTL_DAYS. Comparing
  // the constant against itself is a test that cannot fail, which is how the
  // first version of this check passed while the TTL was mutated to 90 days.
  (() => {
    const fresh = issueInvitationToken(now);
    const days = (fresh.expiresAt.getTime() - now.getTime()) / (24 * 60 * 60 * 1000);
    return Math.abs(days - 7) < 0.001 && INVITATION_TTL_DAYS === 7;
  })(),
);

check("a future expiry is not expired", !isInvitationExpired("2026-06-05T10:00:00Z", now));
check("a past expiry is expired", isInvitationExpired("2026-05-30T10:00:00Z", now));

check(
  "the exact moment of expiry counts as expired",
  isInvitationExpired("2026-06-01T10:00:00Z", now),
);

check(
  "an unreadable expiry counts as expired, not as valid",
  isInvitationExpired("not a date", now),
);

check(
  "an empty expiry counts as expired",
  isInvitationExpired("", now),
);

/* =========================================================
   LINKS
========================================================= */

check(
  "a link is built from the origin and the token",
  invitationLink("https://crm.example.ae", "TOKEN123") === "https://crm.example.ae/invite/TOKEN123",
);

check(
  "a trailing slash on the origin does not double up",
  invitationLink("https://crm.example.ae/", "TOKEN123") === "https://crm.example.ae/invite/TOKEN123",
);

check(
  "several trailing slashes are handled",
  invitationLink("https://crm.example.ae///", "T") === "https://crm.example.ae/invite/T",
);

/* =========================================================
   PASSWORD POLICY — the specific refusals the brief names
========================================================= */

check("Password123 is refused", !assessPassword("Password123").ok);
check("Password123! is refused", !assessPassword("Password123!").ok);
check("P@ssw0rd123 is refused through substitutions", !assessPassword("P@ssw0rd123").ok, JSON.stringify(assessPassword("P@ssw0rd123").problems));
check("Welcome123456 is refused", !assessPassword("Welcome123456").ok);
check("changeme1234 is refused", !assessPassword("changeme1234").ok);
check("Optimus123456 is refused", !assessPassword("Optimus123456").ok);
check("qwertyuiop12 is refused", !assessPassword("qwertyuiop12").ok);

check(
  "a denied word inside a longer password is still refused",
  !assessPassword("myPassword123forwork").ok,
);

check(
  "a digit-only denied run is caught, which only the digit-preserving pass can do",
  // letters() strips digits, so "zq123456789zq" folds to "zqzq" and only the
  // squashed comparison can see "123456789" in it.
  !assessPassword("zq123456789zq").ok,
  JSON.stringify(assessPassword("zq123456789zq").problems),
);

check(
  "a substituted denied word is caught, which only the letter-folding pass can do",
  // squash() keeps the digits, so "Pa55word" stays "pa55word" and never
  // contains "password"; only the folded comparison sees it.
  !assessPassword("Pa55word-xyzq").ok,
  JSON.stringify(assessPassword("Pa55word-xyzq").problems),
);

/* =========================================================
   PASSWORD POLICY — length and shape
========================================================= */

check("an empty password is refused", !assessPassword("").ok);
check(`${MIN_PASSWORD_LENGTH - 1} characters is refused`, !assessPassword("aB3$fG7!kL9").ok);
check(
  `${MAX_PASSWORD_LENGTH + 1} characters is refused`,
  // Varied on purpose. "a".repeat(73) is also refused for having no variety,
  // so it would pass this check even with the length rule deleted.
  (() => {
    const long = "marmalade-ferry-gradient-cobalt-whistle-lantern-prism-quarry-tundra-9".padEnd(
      MAX_PASSWORD_LENGTH + 1,
      "z",
    );
    const result = assessPassword(long);
    return (
      long.length === MAX_PASSWORD_LENGTH + 1 &&
      !result.ok &&
      result.problems.some((problem) => problem.includes("no more than"))
    );
  })(),
);

check("a single repeated character is refused", !assessPassword("aaaaaaaaaaaaaaaa").ok);

check(
  "a short repeated password is told about the repetition, not only the length",
  // The variety rule only applies at full length, so this is the one case
  // where the repeated-character rule is the thing doing the work.
  assessPassword("aaa").problems.some((problem) => problem.includes("repeated")),
  JSON.stringify(assessPassword("aaa").problems),
);

check(
  "too little variety is refused even at a good length",
  !assessPassword("ababababababab").ok,
  JSON.stringify(assessPassword("ababababababab").problems),
);

check("leading whitespace is refused", !assessPassword(" correct horse battery").ok);
check("trailing whitespace is refused", !assessPassword("correct horse battery ").ok);

/* =========================================================
   PASSWORD POLICY — what it accepts
========================================================= */

check(
  "a long passphrase of plain words is accepted",
  assessPassword("marmalade-ferry-gradient-19").ok,
  JSON.stringify(assessPassword("marmalade-ferry-gradient-19").problems),
);

check(
  "a strong mixed password is accepted",
  assessPassword("7hV!qzR2mWpL").ok,
  JSON.stringify(assessPassword("7hV!qzR2mWpL").problems),
);

check(
  "a passphrase is accepted without demanding a symbol",
  assessPassword("quietlobsterwinterglass").ok,
  JSON.stringify(assessPassword("quietlobsterwinterglass").problems),
);

/* =========================================================
   PASSWORD POLICY — personal details
========================================================= */

const context = { email: "shahida@hushlush.ae", fullName: "Shahida Kabeer" };

check(
  "a password containing the email local part is refused",
  !assessPassword("shahida-winter-2026", context).ok,
);

check(
  "a password containing a first name is refused",
  !assessPassword("ShahidaWinter2026", context).ok,
);

check(
  "a password containing a surname is refused",
  !assessPassword("kabeer-quiet-ferry-3", context).ok,
);

check(
  "the name check is case-insensitive",
  !assessPassword("SHAHIDA-quiet-ferry", context).ok,
);

check(
  "an unrelated strong password passes with the same context",
  assessPassword("marmalade-ferry-gradient-19", context).ok,
);

check(
  "short name fragments do not cause false refusals",
  assessPassword("quietlobsterwinterglass", { fullName: "Al Ka", email: "al@x.ae" }).ok,
  JSON.stringify(assessPassword("quietlobsterwinterglass", { fullName: "Al Ka", email: "al@x.ae" }).problems),
);

/* =========================================================
   THE FUNCTION ITSELF
========================================================= */

check(
  "a refusal always explains at least one reason",
  (() => {
    const bad = ["", "short", "Password123", "aaaaaaaaaaaaaa"];
    return bad.every((value) => {
      const result = assessPassword(value);
      return !result.ok && result.problems.length > 0;
    });
  })(),
);

check(
  "an accepted password reports no problems",
  (() => {
    const result = assessPassword("marmalade-ferry-gradient-19");
    return result.ok && result.problems.length === 0;
  })(),
);

console.log(`\n${checks} checks, ${failures} failed.`);

if (failures > 0) process.exit(1);
