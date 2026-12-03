import test from 'node:test';
import assert from 'node:assert/strict';
import { publishedEntry } from './tapnow-public-entry.mjs';

test('finds the legacy script and deferred bootstrap entry without execution', () => {
  const url = 'https://app.tapnow.ai/assets/index-BYslUwhv.js';
  assert.equal(publishedEntry('<script type="module" src="/assets/index-BYslUwhv.js"></script>'), url);
  assert.equal(publishedEntry('<script>(function(){throw Error("never run")})(document,window,{"entry":"/assets/index-BYslUwhv.js","preloads":[]});</script>'), url);
  assert.equal(publishedEntry('<script>{"entry":"https:\\/\\/app.tapnow.ai\\/assets\\/index-BYslUwhv.js"}</script>'), url);
});

test('rejects missing, ambiguous, foreign and non-entry assets', () => {
  for (const html of [
    '<a href="/assets/index-A.js">not bootstrap metadata</a>',
    '<script>{"entry":"/assets/index-A.js","entry":"/assets/index-B.js"}</script>',
    '<script>{"entry":"https://example.com/assets/index-A.js"}</script>',
    '<script src="https://example.com/assets/index-A.js"></script>',
    '<script>{"entry":"/assets/index-A.js?token=x"}</script>',
    '<script>{"entry":"/assets/other.js"}</script>',
  ]) assert.throws(() => publishedEntry(html));
});
