import { createRequire } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import { transformFingerprint } from "./tapnow-transform-fingerprint.mjs";
const require = createRequire(import.meta.url),
  { parse } = require("@babel/parser");
const hash = (code) => {
  const ast = parse(code),
    defs = new Map(ast.program.body.map((n) => [n.id?.name, n]));
  return transformFingerprint(ast.program.body.at(-1), defs);
};
test("local/helper renames do not change the wire adapter fingerprint", () => {
  assert.equal(hash('function first(x){return {model:"v1",image:x}}'), hash('function second(y){return {model:`v1`,image:y}}'));
  assert.equal(hash('function first(x){import("./vendor-shadcn-B-KxZe0F.js");return {images:x.images}}'),hash('function second(y){import("./vendor-shadcn-Cgq-t_n1.js");return {images:y.images}}'));
  assert.equal(
    hash(
      "function helper(x){return {url:x}} function first(a){return helper(a.image)}",
    ),
    hash(
      "function zz(y){return {url:y}} function second(b){return zz(b.image)}",
    ),
  );
});
test("wire keys, literals and helper changes invalidate the fingerprint", () => {
  const original = hash(
    'function helper(x){return {url:x}} function first(a){return {model:"v1",images:helper(a.image)}}',
  );
  for (const code of [
    'function helper(x){return {video_url:x}} function first(a){return {model:"v1",images:helper(a.image)}}',
    'function helper(x){return {url:x}} function first(a){return {model:"v2",images:helper(a.image)}}',
    'function helper(x){return {url:x}} function first(a){return {model:"v1",videos:helper(a.image)}}',
  ])
    assert.notEqual(original, hash(code));
});
