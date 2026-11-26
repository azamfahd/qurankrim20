import { ChatSession } from '../types';

/**
 * Safely converts a numeric timestamp, numeric string, or ISO date string to epoch milliseconds.
 * Returns 0 if the value cannot be parsed into a valid positive timestamp.
 */
export function parseSessionTimestamp(value?: number | string | null): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : 0;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return 0;
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      const num = Number(trimmed);
      return Number.isFinite(num) && num > 0 ? num : 0;
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }
  return 0;
}

/**
 * Returns the most recent activity timestamp for a chat session.
 * Priority: updatedAt -> createdAt -> date -> last message timestamp -> 0.
 */
export function getSessionTimestamp(session?: Partial<ChatSession> | null): number {
  if (!session) return 0;
  const updated = parseSessionTimestamp(session.updatedAt);
  if (updated > 0) return updated;

  const created = parseSessionTimestamp(session.createdAt);
  if (created > 0) return created;

  const dateVal = parseSessionTimestamp(session.date);
  if (dateVal > 0) return dateVal;

  if (Array.isArray(session.messages) && session.messages.length > 0) {
    for (let i = session.messages.length - 1; i >= 0; i--) {
      const msgTs = parseSessionTimestamp(session.messages[i]?.timestamp);
      if (msgTs > 0) return msgTs;
    }
  }

  return 0;
}

/**
 * Sorts chat sessions from newest to oldest (descending) and deduplicates by id,
 * keeping the most recently updated entry when duplicate IDs exist.
 */
export function sortSessionsNewestFirst(sessions: ChatSession[]): ChatSession[] {
  if (!Array.isArray(sessions) || sessions.length === 0) return [];

  const deduped = new Map<string, ChatSession>();
  const withoutId: ChatSession[] = [];

  for (const session of sessions) {
    if (!session || typeof session !== 'object') continue;
    if (!session.id) {
      withoutId.push(session);
      continue;
    }
    const existing = deduped.get(session.id);
    if (!existing || getSessionTimestamp(session) >= getSessionTimestamp(existing)) {
      deduped.set(session.id, session);
    }
  }

  return [...deduped.values(), ...withoutId].sort(
    (a, b) => getSessionTimestamp(b) - getSessionTimestamp(a)
  );
}
