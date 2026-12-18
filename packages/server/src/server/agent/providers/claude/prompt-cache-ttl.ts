/**
 * Claude Code caches the main conversation for five minutes or one hour depending on the account.
 * Paseo compacts idle Claude agents before a one-hour cache expires (see idle-compaction.ts), so it
 * asks Claude Code for the one-hour cache unless the user already chose a TTL themselves.
 */
export const CLAUDE_PROMPT_CACHE_TTL_ENV = "CLAUDE_CODE_PROMPT_CACHE_TTL";
export const DEFAULT_CLAUDE_PROMPT_CACHE_TTL = "1h";

/** Env vars through which the user already picked a cache duration; Paseo leaves those alone. */
const USER_CACHE_TTL_CHOICES = [
  CLAUDE_PROMPT_CACHE_TTL_ENV,
  "FORCE_PROMPT_CACHING_5M",
  "ENABLE_PROMPT_CACHING_1H",
  "DISABLE_PROMPT_CACHING",
] as const;

export function withClaudePromptCacheTtlDefault<T extends Record<string, string | undefined>>(
  env: T,
): T {
  if (USER_CACHE_TTL_CHOICES.some((name) => (env[name] ?? "").trim() !== "")) {
    return env;
  }
  return { ...env, [CLAUDE_PROMPT_CACHE_TTL_ENV]: DEFAULT_CLAUDE_PROMPT_CACHE_TTL };
}
