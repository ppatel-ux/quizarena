// Reads runtime settings from command-line flags (--name=value) and environment variables.
// Flags win over environment variables; both win over the defaults.

const flags = Object.fromEntries(
  process.argv
    .slice(2)
    .filter((arg) => arg.startsWith('--'))
    .map((arg) => {
      const [name, ...rest] = arg.slice(2).split('=');
      return [name, rest.length ? rest.join('=') : 'true'];
    }),
);

function raw(flag, envName) {
  if (flags[flag] !== undefined) return flags[flag];
  return process.env[envName];
}

function readNumber(flag, envName, fallback, { min = -Infinity, max = Infinity } = {}) {
  const value = raw(flag, envName);
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    console.warn(`Ignoring invalid value "${value}" for --${flag}; using ${fallback}.`);
    return fallback;
  }
  return parsed;
}

function readSwitch(flag, envName, fallback) {
  const value = raw(flag, envName);
  if (value === undefined || value === '') return fallback;
  return !['off', 'false', '0', 'no'].includes(String(value).toLowerCase());
}

export function readSettings({ port, tokenSecret }) {
  const minDelayMs = readNumber('min-delay', 'MIN_DELAY_MS', 300, { min: 0, max: 60_000 });
  const maxDelayMs = readNumber('max-delay', 'MAX_DELAY_MS', 1500, { min: 0, max: 60_000 });
  return {
    port: readNumber('port', 'PORT', port, { min: 1, max: 65_535 }),
    chaos: {
      enabled: readSwitch('chaos', 'CHAOS', true),
      minDelayMs: Math.min(minDelayMs, maxDelayMs),
      maxDelayMs: Math.max(minDelayMs, maxDelayMs),
      failRate: readNumber('fail-rate', 'FAIL_RATE', 1 / 15, { min: 0, max: 1 }),
    },
    tokenTtlMinutes: readNumber('token-ttl', 'TOKEN_TTL_MINUTES', 60, { min: 0.1, max: 60 * 24 * 30 }),
    tokenSecret: raw('secret', 'TOKEN_SECRET') || tokenSecret,
  };
}
