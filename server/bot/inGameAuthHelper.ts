import type { InGameAuthCommandFormat } from '../../src/shared/types.ts';

export type ServerAuthSignal =
  | { kind: 'register'; cleanMessage: string; suggestedCommand: string }
  | { kind: 'login'; cleanMessage: string; suggestedCommand: string }
  | { kind: 'success'; cleanMessage: string }
  | { kind: 'wrong_password'; cleanMessage: string };

/**
 * Strip Minecraft section-sign formatting (§a, §l, §x...) and ANSI sequences.
 */
export function stripFormattingCodes(raw: string): string {
  return raw
    .replace(/\u00a7[0-9a-fk-orx]/gi, '')
    .replace(/\u001b\[[0-9;]*m/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildAuthCommand(
  action: 'login' | 'register',
  password: string,
  format: InGameAuthCommandFormat
): string {
  const safePw = password.replace(/[\r\n]/g, '').trim();
  if (action === 'register') {
    if (format === 'single_register') return `/register ${safePw}`;
    if (format === 'short_cmd') return `/reg ${safePw} ${safePw}`;
    return `/register ${safePw} ${safePw}`;
  }
  if (format === 'short_cmd') return `/l ${safePw}`;
  return `/login ${safePw}`;
}

export function formatSuggestedPromptCommand(
  action: 'login' | 'register',
  format: InGameAuthCommandFormat
): string {
  if (action === 'register') {
    if (format === 'single_register') return '/register <password>';
    if (format === 'short_cmd') return '/reg <password> <password>';
    return '/register <password> <password>';
  }
  if (format === 'short_cmd') return '/l <password>';
  return '/login <password>';
}

export function maskAuthCommand(command: string): string {
  const parts = command.trim().split(/\s+/);
  if (parts.length <= 1) return command;
  return `${parts[0]} ${parts.slice(1).map(() => '********').join(' ')}`;
}

const SUCCESS_PATTERNS: RegExp[] = [
  /successfully logged in/i,
  /logged in successfully/i,
  /you are now logged in/i,
  /successfully registered/i,
  /registered successfully/i,
  /you have (?:been )?registered/i,
  /account (?:has been )?created/i,
  /authenticated successfully/i,
  /login successful/i,
  /registration complete/i,
];

const WRONG_PASSWORD_PATTERNS: RegExp[] = [
  /wrong password/i,
  /incorrect password/i,
  /invalid password/i,
  /passwords (?:do not|don't) match/i,
];

const REGISTER_PATTERNS: RegExp[] = [
  /\/register\b/i,
  /\/reg\s+[<\[]/i,
  /please register\b/i,
  /register (?:using|with)\b/i,
  /you are not registered/i,
  /not registered yet/i,
  /create (?:an |your )?account/i,
  /register to (?:play|join|continue)/i,
  /confirm your password/i,
];

const LOGIN_PATTERNS: RegExp[] = [
  /\/login\b/i,
  /\/l\s+[<\[]/i,
  /please login\b/i,
  /please log in\b/i,
  /login (?:using|with)\b/i,
  /log in (?:using|with)\b/i,
  /already registered\b/i,
  /authenticate (?:using|with)\b/i,
  /enter your password/i,
];

/**
 * Inspect server-originated chat, actionbar, title, or kick text for
 * AuthMe / LoginSecurity / nLogin / LibreLogin style prompts.
 */
export function detectServerAuthSignal(
  rawText: string,
  commandFormat: InGameAuthCommandFormat = 'double_register'
): ServerAuthSignal | null {
  const clean = stripFormattingCodes(rawText);
  if (!clean || clean.length < 4) return null;

  // Ignore obvious player-to-player chat lines unless they explicitly include an auth slash hint
  const looksLikePlayerChat = /^<[a-zA-Z0-9_]{2,16}>\s/.test(clean);
  if (looksLikePlayerChat && !/\/(?:register|reg|login)\b/i.test(clean)) {
    return null;
  }

  if (SUCCESS_PATTERNS.some((re) => re.test(clean))) {
    return { kind: 'success', cleanMessage: clean };
  }

  if (WRONG_PASSWORD_PATTERNS.some((re) => re.test(clean))) {
    return { kind: 'wrong_password', cleanMessage: clean };
  }

  if (REGISTER_PATTERNS.some((re) => re.test(clean))) {
    return {
      kind: 'register',
      cleanMessage: clean,
      suggestedCommand: formatSuggestedPromptCommand('register', commandFormat),
    };
  }

  if (LOGIN_PATTERNS.some((re) => re.test(clean))) {
    return {
      kind: 'login',
      cleanMessage: clean,
      suggestedCommand: formatSuggestedPromptCommand('login', commandFormat),
    };
  }

  return null;
}
