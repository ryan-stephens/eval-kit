// Help-article retrieval for the example: plain keyword overlap, so the retrieval eval costs nothing.
import { readFileSync } from 'node:fs';

const articles = JSON.parse(readFileSync(new URL('./kb/articles.json', import.meta.url), 'utf8'));
const words = (s) => new Set(s.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []);
const index = articles.map((a) => ({ id: a.id, words: words(`${a.title} ${a.text}`) }));

export function search(query, k = 3) {
  const q = words(query);
  return index
    .map((a) => ({ id: a.id, score: [...q].filter((w) => a.words.has(w)).length }))
    .filter((a) => a.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map((a) => a.id);
}
