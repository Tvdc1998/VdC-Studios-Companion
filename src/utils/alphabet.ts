import type { MediaItem } from '@/models/media';

/** First letter for the A–Z list. Non-Latin starts go to "#". */
export function firstLetter(value: string): string {
  const plain = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  const char = plain.charAt(0).toUpperCase();
  return char >= 'A' && char <= 'Z' ? char : '#';
}

export interface LetterSection {
  letter: string;
  items: MediaItem[];
}

/**
 * Group items that are already sorted by the server into letter sections.
 * Consecutive items with the same first letter form one section, so the
 * server order is kept.
 */
export function groupByLetter(items: MediaItem[], key: 'name' | 'sortName'): LetterSection[] {
  const sections: LetterSection[] = [];
  for (const item of items) {
    const raw = key === 'sortName' ? item.sortName : item.name;
    const letter = firstLetter(raw || item.name);
    const last = sections[sections.length - 1];
    if (last && last.letter === letter) last.items.push(item);
    else sections.push({ letter, items: [item] });
  }
  return sections;
}

export function chunk<T>(list: T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < list.length; i += size) rows.push(list.slice(i, i + size));
  return rows;
}
