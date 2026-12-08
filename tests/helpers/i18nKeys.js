import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Collect every English text that the Dutch dictionary must cover:
 * literal arguments of t()/say()/translate() in js/, [data-i18n] content and attributes in index.html,
 * user-facing text in the data files, and model texts that the UI translates by value.
 */
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

async function jsFiles(directory) {
  const entries = await readdir(join(ROOT, directory), { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await jsFiles(path));
    else if (entry.name.endsWith('.js') && !path.endsWith(join('i18n', 'nl.js'))) files.push(path);
  }
  return files;
}

/** String literals in the first argument of each call to name(…); template literals with ${} are skipped. */
export function literalArguments(source, names = ['t', 'say']) {
  const keys = [];
  const callPattern = new RegExp(`(?<![\\w.$])(${names.join('|')})\\(`, 'g');
  const translatePattern = /(?<![\w.$])translate\(\s*[\w.]+\s*,/g;
  const scan = start => {
    let depth = 0;
    let index = start;
    const literals = [];
    while (index < source.length) {
      const character = source[index];
      if (character === "'" || character === '"' || character === '`') {
        let end = index + 1;
        let text = '';
        while (end < source.length && source[end] !== character) {
          if (source[end] === '\\') { text += source[end + 1]; end += 2; continue; }
          text += source[end];
          end += 1;
        }
        if (!(character === '`' && text.includes('${'))) literals.push(text);
        index = end + 1;
        continue;
      }
      if (character === '(' || character === '{' || character === '[') depth += 1;
      if (character === ')' || character === '}' || character === ']') {
        if (depth === 0) break;
        depth -= 1;
      }
      if (character === ',' && depth === 0) break;
      index += 1;
    }
    return literals;
  };
  for (const match of source.matchAll(callPattern)) keys.push(...scan(match.index + match[0].length));
  for (const match of source.matchAll(translatePattern)) keys.push(...scan(match.index + match[0].length));
  return keys;
}

const normalise = text => text.replace(/\s+/g, ' ').trim();

/** Content of each element marked data-i18n, and the attributes named in data-i18n-attr. */
export function staticPageKeys(html) {
  const keys = [];
  const openTag = /<([a-z0-9]+)\b([^>]*)>/gi;
  for (const match of html.matchAll(openTag)) {
    const [whole, tag, attributes] = match;
    const attributeList = /data-i18n-attr="([^"]+)"/.exec(attributes);
    if (attributeList) {
      for (const name of attributeList[1].split(',').map(item => item.trim())) {
        const value = new RegExp(`\\s${name}="([^"]*)"`).exec(attributes);
        if (value) keys.push(normalise(value[1]));
      }
    }
    if (!/\sdata-i18n(\s|>|$)/.test(attributes + '>')) continue;
    let depth = 1;
    let cursor = match.index + whole.length;
    const tagPattern = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
    tagPattern.lastIndex = cursor;
    let close;
    while ((close = tagPattern.exec(html))) {
      depth += close[1] ? -1 : 1;
      if (depth === 0) { keys.push(normalise(html.slice(cursor, close.index))); break; }
    }
  }
  return keys;
}

async function json(path) {
  return JSON.parse(await readFile(join(ROOT, path), 'utf8'));
}

export async function collectKeys() {
  const keys = new Map();
  const add = (text, where) => {
    if (typeof text !== 'string' || !text.trim()) return;
    if (!keys.has(text)) keys.set(text, where);
  };
  for (const file of await jsFiles('js')) {
    const source = await readFile(join(ROOT, file), 'utf8');
    literalArguments(source).forEach(text => add(text, file));
    if (file.endsWith(join('model', 'checks.js'))) {
      for (const match of source.matchAll(/check\('\w+', '([^']+)'/g)) add(match[1], `${file} (check title)`);
      const words = /const ANSWER_WORDS = \{([\s\S]*?)\};/.exec(source)?.[1] ?? '';
      for (const match of words.matchAll(/:\s*(['"])(.*?)\1/g)) add(match[2], `${file} (answer word)`);
      for (const match of source.matchAll(/label: '([^']+)', flag:/g)) add(match[1], `${file} (surface)`);
    }
    if (file.endsWith(join('model', 'screening.js'))) {
      for (const match of source.matchAll(/const NOTE_\w+ = '([^']+)'/g)) add(match[1], file);
    }
    if (file.endsWith(join('model', 'sources.js')) || file.endsWith(join('model', 'suggestions.js'))) {
      for (const match of source.matchAll(/(?:MESSAGE|LABEL) = '([^']+)'/g)) add(match[1], file);
      for (const match of source.matchAll(/unavailable\([^,]+,[^,]+, '([^']+)'\)/g)) add(match[1], file);
    }
    if (file.endsWith(join('app', 'state.js'))) {
      for (const match of source.matchAll(/stateNotice = '([^']+)'/g)) add(match[1], file);
    }
  }
  const html = await readFile(join(ROOT, 'index.html'), 'utf8');
  staticPageKeys(html).forEach(text => add(text, 'index.html'));

  const questions = (await json('data/questions.json')).questions;
  for (const question of questions) {
    ['chapter', 'text', 'hint', 'unit'].forEach(field => add(question[field], `questions.json#${question.id}.${field}`));
    for (const option of question.options) add(typeof option === 'string' ? option : option.label, `questions.json#${question.id}.options`);
    if (question.link) add(question.link.label, `questions.json#${question.id}.link`);
  }
  for (const solution of (await json('data/solutions.json')).solutions) {
    ['title', 'benefit', 'challenge', 'cost'].forEach(field => add(solution[field], `solutions.json#${solution.id}.${field}`));
    for (const [text] of solution.ex ?? []) add(text, `solutions.json#${solution.id}.ex`);
  }
  const weights = await json('data/weights.json');
  Object.values(weights.suggestionFlagLabels).forEach(label => add(label, 'weights.json#suggestionFlagLabels'));
  Object.values(weights.mcda.criteria).forEach(criterion => add(criterion.label, 'weights.json#mcda.criteria'));
  Object.values(weights.suggestionChapters).forEach(chapter => add(chapter.sub, 'weights.json#suggestionChapters'));
  Object.values((await json('data/sources.json')).sources).forEach(source => {
    add(source.label, 'sources.json');
    Object.entries(source.screening ?? {}).forEach(([field, text]) => add(text, `sources.json#screening.${field}`));
  });
  return keys;
}

export const placeholders = text => [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort();
