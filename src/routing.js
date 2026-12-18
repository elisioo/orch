// Which model does a call deserve? Every agent call is given a tier, and the tier picks the model and effort.
// Cheap first: a small model for small jobs, a bigger one only when the work is risky or the cheap one has failed.

export const TIERS = ['light', 'standard', 'heavy'];

const DEFAULTS = {
  claude: {
    models: { light: 'haiku', standard: 'sonnet', heavy: 'opus' },
    effort: { light: 'low', standard: 'medium', heavy: 'high' },
  },
};

export const RISKY = /auth|login|session|passw|token|secret|payment|billing|stripe|checkout|webhook|secur|crypt|permission|role|admin|migrat|\.sql$|middleware|polic|upload|\.env/i;
const TRIVIAL = /\b(typos?|renam\w*|comments?|docs?|documentation|readme|wording|spelling|copy|labels?|format\w*|whitespace|bump|changelog|lint)\b/i;

// setting is what the config holds for one agent: a single name for every tier, or { light, standard, heavy }.
export function resolve(kind, agent, tier, setting) {
  if (typeof setting === 'string') return setting;
  return setting?.[tier] ?? DEFAULTS[agent]?.[kind][tier] ?? null;
}

export function up(tier) {
  return TIERS[Math.min(TIERS.indexOf(tier) + 1, TIERS.length - 1)];
}

export function changedLines(patch) {
  return patch.split('\n').filter((l) => /^[+-](?![+-])/.test(l)).length;
}

// The writer starts cheap. A big model is reached by failing a round (see escalate), not by guessing up front.
export function writeTier(task, files = []) {
  const risky = RISKY.test(task) || files.some((f) => RISKY.test(f));
  if (!risky && task.length <= 200 && files.length <= 3 && TRIVIAL.test(task)) return 'light';
  return 'standard';
}

// A review only reads, so a strong model is cheap here, and it is where a mistake in risky code gets caught.
export function readTier(change) {
  if (change.files.some((f) => RISKY.test(f)) || changedLines(change.patch) > 400) return 'heavy';
  return 'standard';
}

export function lensTier(lens, change) {
  if (lens === 'simplicity') return 'light';
  if (lens === 'security' || lens === 'correctness') return readTier(change);
  return 'standard';
}

// After a failed round: a reviewer's blocker, or checks failing twice, means the model was not up to it.
export function escalate(tier, source, checkFailures) {
  return source === 'reader' || checkFailures > 1 ? up(tier) : tier;
}

// One agent checking its own work: the review goes to a bigger model than the one that wrote the change,
// so a second opinion is not the same model agreeing with itself. Different agents keep the review's own tier.
export function reviewTier(readerTier, writerTier, sameAgent) {
  if (!sameAgent || TIERS.indexOf(readerTier) > TIERS.indexOf(writerTier)) return readerTier;
  return up(writerTier);
}
