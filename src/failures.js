// What went wrong in an agent call, from the error text its adapter returned (the CLI's last stderr lines or its
// error event). The kind decides what orch does next: a usage limit or a missing sign-in means this agent cannot
// work now, so another agent takes the job; a busy service is tried once more; anything else is reported as is.
const KINDS = [
  {
    kind: 'limit',
    test: /usage limit|rate[ _-]?limit|quota|resource[_ ]exhausted|insufficient[_ ]quota|too many requests|(?:status|error|http)[: ]+429\b|429 (?:too many|resource)|limit (?:reached|exceeded)|hit your (?:\w+ )?limit|out of credits|no credits(?: left| remaining)?|insufficient credits?|credits? exhausted|credit balance is too low|billing hard limit|out of (?:extra )?usage|capacity exhausted|try again (?:at|in|after)|reset(?:s)? (?:at|in)\b/i,
    what: (a) => `${a} has reached its usage limit`,
    advice: (a) => `Wait for ${a}'s limit to reset, or install or sign in to another agent so orch can hand the job over.`,
  },
  {
    kind: 'auth',
    test: /not (?:logged|signed) in|log ?in required|please (?:log|sign) ?in|run .{0,20}login|unauthori[sz]ed|\b401\b|invalid (?:api[ _-]?key|token|credentials)|authentication (?:failed|required|error)|(?:token|session|credentials?) (?:has )?expired/i,
    what: (a) => `${a} is not signed in`,
    advice: (a) => `Sign in to ${a} (run "${a} login" or open it once in a terminal), then run orch again.`,
  },
  {
    kind: 'missing',
    test: /exited with code 127|is not installed|not recognized as an internal or external command|command not found|ENOENT/i,
    what: (a) => `${a} could not be started`,
    advice: (a) => `Check that ${a} is installed and on your PATH ("orch doctor" lists what orch can find).`,
  },
  {
    kind: 'busy',
    test: /overloaded|(?:status|error|http)[: ]+5(?:0[234]|29)\b|service unavailable|bad gateway|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|network (?:error|is unreachable)|fetch failed/i,
    what: (a) => `${a}'s service could not be reached or was overloaded`,
    advice: () => 'Check your internet connection, then run it again in a minute.',
  },
  {
    kind: 'timeout',
    test: /timed out/i,
    what: (a) => `${a} ran past the time limit`,
    advice: () => 'Split the task into smaller ones, or raise "timeoutMinutes" in orch.config.json.',
  },
];

// The kinds where this agent cannot do the job right now, so another one should.
export const HAND_OVER = new Set(['limit', 'auth', 'missing']);

export function classify(agent, error) {
  if (!error) return null;
  const text = String(error);
  const found = KINDS.find((k) => k.test.test(text));
  if (!found) return { kind: 'other', agent, message: `${agent} failed`, advice: 'Read the error in the report, then run it again or fix it by hand.', detail: text };
  return { kind: found.kind, agent, message: found.what(agent), advice: found.advice(agent), detail: text };
}

// One line for the report: what happened, then what was tried, then the agent's own words.
export function explain(failure, handoffs = []) {
  if (!failure) return '';
  const tried = handoffs.length ? ` (${handoffs.map((h) => `${h.message}, so ${h.to} took over`).join('; ')})` : '';
  const detail = failure.detail.split('\n').map((l) => l.trim()).filter(Boolean).slice(-3).join(' ').slice(0, 400);
  return `${failure.message}${tried}. ${detail ? `The agent said: ${detail}` : ''}`.trim();
}
