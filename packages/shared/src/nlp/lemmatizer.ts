import type { LanguageCode } from '../types.js';

const IRREGULAR_EN: Record<string, string> = {
  // Common irregular verbs
  am: 'be', is: 'be', are: 'be', was: 'be', were: 'be', been: 'be', being: 'be',
  had: 'have', has: 'have', having: 'have',
  did: 'do', does: 'do', done: 'do', doing: 'do',
  went: 'go', gone: 'go', goes: 'go', going: 'go',
  said: 'say', says: 'say', saying: 'say',
  made: 'make', makes: 'make', making: 'make',
  got: 'get', gotten: 'get', gets: 'get', getting: 'get',
  knew: 'know', known: 'know', knows: 'know',
  thought: 'think', thinks: 'think',
  took: 'take', taken: 'take', takes: 'take', taking: 'take',
  saw: 'see', seen: 'see', sees: 'see',
  came: 'come', comes: 'come', coming: 'come',
  gave: 'give', given: 'give', gives: 'give', giving: 'give',
  found: 'find', finds: 'find',
  told: 'tell', tells: 'tell',
  became: 'become', becomes: 'become',
  left: 'leave', leaves: 'leave', leaving: 'leave',
  felt: 'feel', feels: 'feel',
  brought: 'bring', brings: 'bring',
  began: 'begin', begun: 'begin', begins: 'begin',
  kept: 'keep', keeps: 'keep',
  held: 'hold', holds: 'hold',
  wrote: 'write', written: 'write', writes: 'write', writing: 'write',
  stood: 'stand', stands: 'stand',
  heard: 'hear', hears: 'hear',
  meant: 'mean', means: 'mean',
  met: 'meet', meets: 'meet',
  ran: 'run', runs: 'run', running: 'run',
  paid: 'pay', pays: 'pay',
  sat: 'sit', sits: 'sit', sitting: 'sit',
  spoke: 'speak', spoken: 'speak', speaks: 'speak',
  lay: 'lie', lain: 'lie', lying: 'lie',
  led: 'lead', leads: 'lead',
  grew: 'grow', grown: 'grow',
  lost: 'lose', loses: 'lose', losing: 'lose',
  fell: 'fall', fallen: 'fall',
  sent: 'send', sends: 'send',
  built: 'build', builds: 'build',
  understood: 'understand',
  drew: 'draw', drawn: 'draw',
  broke: 'break', broken: 'break',
  spent: 'spend', spends: 'spend',
  bought: 'buy', buys: 'buy',
  wore: 'wear', worn: 'wear',
  chose: 'choose', chosen: 'choose',
  drove: 'drive', driven: 'drive',
  ate: 'eat', eaten: 'eat',
  drank: 'drink', drunk: 'drink',
  flew: 'fly', flown: 'fly',
  forgot: 'forget', forgotten: 'forget',
  slept: 'sleep',
  taught: 'teach',
  caught: 'catch',
  fought: 'fight',
  // Common irregular plurals & adjectives
  children: 'child',
  men: 'man',
  women: 'woman',
  people: 'person',
  teeth: 'tooth',
  feet: 'foot',
  mice: 'mouse',
  lives: 'life',
  knives: 'knife',
  wives: 'wife',
  better: 'good',
  best: 'good',
  worse: 'bad',
  worst: 'bad',
};

const DOUBLE_CONSONANT_SUFFIX = /([bcdfghjklmnpqrstvwxyz])\1$/;
const KEEP_DOUBLE_END = /(?:ll|ss|ff|zz)$/;

export function lemmatizeWord(raw: string, lang: LanguageCode): string {
  const cleaned = raw.trim();
  if (!cleaned) return '';

  if (lang === 'zh') {
    return cleaned;
  }

  const lower = cleaned.toLowerCase().replace(/^['’\-]+|['’\-]+$/g, '');
  if (!lower) return '';
  if (IRREGULAR_EN[lower]) return IRREGULAR_EN[lower];
  if (lower.length <= 3) return lower;

  // Plural & 3rd person singular
  if (lower.endsWith('ies') && lower.length > 4) {
    return lower.slice(0, -3) + 'y';
  }
  if (
    (lower.endsWith('ches') ||
      lower.endsWith('shes') ||
      lower.endsWith('xes') ||
      lower.endsWith('zes') ||
      lower.endsWith('sses')) &&
    lower.length > 4
  ) {
    return lower.slice(0, -2);
  }
  if (lower.endsWith('s') && !lower.endsWith('ss') && !lower.endsWith('us') && !lower.endsWith('is')) {
    const stem = lower.slice(0, -1);
    if (IRREGULAR_EN[stem]) return IRREGULAR_EN[stem];
    return stem;
  }

  // -ing forms
  if (lower.endsWith('ing') && lower.length > 5) {
    const stem = lower.slice(0, -3);
    if (DOUBLE_CONSONANT_SUFFIX.test(stem) && !KEEP_DOUBLE_END.test(stem)) {
      return stem.slice(0, -1);
    }
    if (stem.endsWith('at') || stem.endsWith('iz') || stem.endsWith('ak') || stem.endsWith('iv') || stem.endsWith('ov') || stem.endsWith('us') || stem.endsWith('ic')) {
      return stem + 'e';
    }
    return stem;
  }

  // -ed forms
  if (lower.endsWith('ied') && lower.length > 4) {
    return lower.slice(0, -3) + 'y';
  }
  if (lower.endsWith('ed') && lower.length > 4) {
    const stem = lower.slice(0, -2);
    if (DOUBLE_CONSONANT_SUFFIX.test(stem) && !KEEP_DOUBLE_END.test(stem)) {
      return stem.slice(0, -1);
    }
    if (stem.endsWith('at') || stem.endsWith('iz') || stem.endsWith('iv') || stem.endsWith('ov') || stem.endsWith('us') || stem.endsWith('ic')) {
      return stem + 'e';
    }
    return stem;
  }

  return lower;
}

export function normalizePhraseKey(text: string, lang: LanguageCode): string {
  const collapsed = text.trim().replace(/\s+/g, ' ');
  return lang === 'en' ? collapsed.toLowerCase() : collapsed;
}
