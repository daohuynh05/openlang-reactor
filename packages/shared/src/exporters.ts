import type { SavedItem } from './types.js';

function escapeCsvCell(value: string): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function escapeTsvCell(value: string): string {
  return String(value ?? '')
    .replace(/\t/g, ' ')
    .replace(/\r?\n/g, '<br>');
}

export function buildYouTubeTimestampUrl(videoId: string, timestampSec: number): string {
  if (!videoId) return '';
  const sec = Math.max(0, Math.floor(timestampSec || 0));
  return `https://youtu.be/${videoId}?t=${sec}`;
}

/**
 * UTF-8 BOM CSV so Microsoft Excel opens Vietnamese and Chinese characters cleanly.
 */
export function exportToCsv(items: SavedItem[]): string {
  const headers = [
    'Type',
    'Language',
    'Text',
    'Lemma',
    'Phonetic',
    'Translation',
    'Stage',
    'ColorTag',
    'ContextSentence',
    'ContextTranslation',
    'VideoLink',
    'Notes',
    'CreatedAt',
  ];

  const rows = items.map((item) =>
    [
      item.item_type,
      item.language_code,
      item.text,
      item.lemma,
      item.phonetic,
      item.translation,
      item.stage,
      item.color_tag,
      item.context_sentence,
      item.context_translation,
      buildYouTubeTimestampUrl(item.video_id, item.timestamp_sec),
      item.notes,
      item.created_at,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
}

/**
 * Anki-ready Tab-Separated file (Front \t Back \t Tags).
 * Import in Anki: File -> Import -> Fields separated by Tab, Allow HTML in fields.
 */
export function exportToAnkiTsv(items: SavedItem[]): string {
  return items
    .map((item) => {
      const frontParts = [
        `<b>${escapeTsvCell(item.text)}</b>`,
        item.phonetic ? `<div style="color:#666">${escapeTsvCell(item.phonetic)}</div>` : '',
        item.context_sentence
          ? `<div style="margin-top:8px;font-size:0.9em">${escapeTsvCell(item.context_sentence)}</div>`
          : '',
      ].filter(Boolean);

      const ytLink = buildYouTubeTimestampUrl(item.video_id, item.timestamp_sec);
      const backParts = [
        `<b>${escapeTsvCell(item.translation)}</b>`,
        item.context_translation
          ? `<div style="margin-top:6px">${escapeTsvCell(item.context_translation)}</div>`
          : '',
        item.notes ? `<div style="margin-top:6px;color:#555">${escapeTsvCell(item.notes)}</div>` : '',
        ytLink ? `<div style="margin-top:8px"><a href="${ytLink}">Watch on YouTube</a></div>` : '',
      ].filter(Boolean);

      const tags = [
        'OpenLangReactor',
        `lang::${item.language_code}`,
        `type::${item.item_type}`,
        item.color_tag !== 'none' ? `tag::${item.color_tag}` : '',
      ]
        .filter(Boolean)
        .join(' ');

      return `${frontParts.join('')}\t${backParts.join('')}\t${tags}`;
    })
    .join('\n');
}

export function exportToJson(items: SavedItem[]): string {
  return JSON.stringify(
    {
      app: 'OpenLang Reactor',
      version: 1,
      exportedAt: new Date().toISOString(),
      items,
    },
    null,
    2
  );
}

export function parseJsonBackup(raw: string): SavedItem[] {
  const parsed = JSON.parse(raw) as { items?: SavedItem[] } | SavedItem[];
  const list = Array.isArray(parsed) ? parsed : parsed.items;
  if (!Array.isArray(list)) {
    throw new Error('File backup không đúng định dạng OpenLang Reactor.');
  }
  return list.filter((i) => i && typeof i.text === 'string' && typeof i.lemma === 'string');
}
