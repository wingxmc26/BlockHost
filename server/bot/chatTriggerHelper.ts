import type { ChatTriggerRule } from '../../src/shared/types.ts';

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function extractChatSpeaker(rawMessage: string): { speaker: string | null; body: string } {
  const clean = rawMessage.trim();
  // Match standard "<Player> message" or "[Rank] Player: message"
  const angleMatch = clean.match(/^<([a-zA-Z0-9_]{2,20})>\s+(.+)$/);
  if (angleMatch) {
    return { speaker: angleMatch[1], body: angleMatch[2] };
  }
  const colonMatch = clean.match(/^(?:\[[^\]]+\]\s*)*([a-zA-Z0-9_]{2,20}):\s+(.+)$/);
  if (colonMatch) {
    return { speaker: colonMatch[1], body: colonMatch[2] };
  }
  return { speaker: null, body: clean };
}

export function isSelfChatMessage(rawMessage: string, botUsername: string): boolean {
  const trimmed = rawMessage.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('[You -> Server]') || trimmed.startsWith('[Auto-Chat]')) {
    return true;
  }
  const { speaker } = extractChatSpeaker(trimmed);
  if (speaker && speaker.toLowerCase() === botUsername.trim().toLowerCase()) {
    return true;
  }
  return false;
}

export function detectTpaRequester(rawMessage: string): string | null {
  const clean = rawMessage.trim();
  // Avoid matching normal player chat pretending to be TPA
  if (/^<[a-zA-Z0-9_]{2,20}>/.test(clean)) return null;

  const patterns = [
    /^([a-zA-Z0-9_]{2,20})\s+has requested to teleport to you/i,
    /^([a-zA-Z0-9_]{2,20})\s+wants to teleport to you/i,
    /^([a-zA-Z0-9_]{2,20})\s+has sent you a teleport request/i,
    /^([a-zA-Z0-9_]{2,20})\s+requested to teleport/i,
  ];
  for (const regex of patterns) {
    const m = clean.match(regex);
    if (m?.[1]) return m[1];
  }
  return null;
}

export function detectMentionOrWhisper(rawMessage: string, botUsername: string): boolean {
  if (isSelfChatMessage(rawMessage, botUsername)) return false;
  const clean = rawMessage.trim();
  if (/\bwhispers\s+to\s+you\b|\bwhispered\s+to\s+you\b|\[.*->\s*me\]/i.test(clean)) {
    return true;
  }
  const safeUser = escapeRegExp(botUsername.trim());
  if (!safeUser) return false;
  const mentionRegex = new RegExp(`(^|\\W)@?${safeUser}(\\W|$)`, 'i');
  return mentionRegex.test(clean);
}

export function evaluateChatTrigger(
  rawMessage: string,
  botUsername: string,
  rule: ChatTriggerRule
): string | null {
  if (!rule.enabled || isSelfChatMessage(rawMessage, botUsername)) return null;
  const clean = rawMessage.trim();
  const pattern = rule.pattern.trim();
  if (!pattern) return null;

  const { speaker, body } = extractChatSpeaker(clean);
  const targetText = body || clean;

  let matched = false;
  if (rule.matchType === 'exact') {
    matched =
      targetText.toLowerCase() === pattern.toLowerCase() ||
      clean.toLowerCase() === pattern.toLowerCase();
  } else if (rule.matchType === 'contains') {
    matched = targetText.toLowerCase().includes(pattern.toLowerCase());
  } else if (rule.matchType === 'regex') {
    try {
      const re = new RegExp(pattern, 'i');
      matched = re.test(targetText);
    } catch {
      matched = false;
    }
  }

  if (!matched) return null;

  const safeAction = rule.actionCommand
    .replace(/\{player\}/gi, speaker || '')
    .replace(/[\r\n]/g, '')
    .trim();
  return safeAction || null;
}
