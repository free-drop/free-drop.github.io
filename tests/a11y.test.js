import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('document language is declared', async () => {
  const html = await read('index.html');
  assert.match(html, /<html\b[^>]*\blang=["'][^"']+["']/i);
});

test('inputs have an accessible name from a label or aria-label', async () => {
  const pageFiles = (await readdir(new URL('../js/ui/pages/', import.meta.url))).filter(file => file.endsWith('.js'));
  const sources = [
    { name: 'index.html', text: await read('index.html') },
    ...await Promise.all(pageFiles.map(async file => ({ name: file, text: await read(`js/ui/pages/${file}`) })))
  ];

  for (const { name, text } of sources) {
    const inputs = [...text.matchAll(/<input\b([^>]*)>/gi)];
    for (const input of inputs) {
      const attributes = input[1];
      const id = attributes.match(/\bid=["']([^"']+)["']/i)?.[1];
      const hasAriaLabel = /\baria-label=["'][^"']+["']/i.test(attributes);
      const hasForLabel = id && new RegExp(`<label\\b[^>]*\\bfor=["']${id}["']`).test(text);
      const before = text.slice(Math.max(0, input.index - 240), input.index);
      const hasWrappingLabel = before.lastIndexOf('<label') > before.lastIndexOf('</label');
      assert.ok(hasAriaLabel || hasForLabel || hasWrappingLabel, `${name} input lacks an accessible label: ${input[0]}`);
    }
  }
});

test('images and SVGs have a text alternative or are marked decorative', async () => {
  const [html, reportSections] = await Promise.all([
    read('index.html'),
    read('js/ui/reportSections.js')
  ]);
  for (const source of [html, reportSections]) {
    for (const image of source.matchAll(/<(?:img|svg)\b([^>]*)>/gi)) {
      const attributes = image[1];
      const decorative = /\baria-hidden=["']true["']/i.test(attributes);
      const named = /\b(?:alt|aria-label|aria-labelledby)=["'][^"']+["']/i.test(attributes);
      const hasTitle = /^svg\b/i.test(image[0]) &&
        /<title\b[^>]*>[^<]+<\/title>/i.test(source.slice(image.index, image.index + 500));
      assert.ok(decorative || named || hasTitle, `Image/SVG lacks an accessible text alternative: ${image[0]}`);
    }
  }
});
