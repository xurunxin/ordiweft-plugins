import test from 'node:test';import assert from 'node:assert/strict';import {arkAPIKey} from './credentials.mjs';
test('Ark accepts either reviewed environment name and rejects conflicting credentials without leaking either key',()=>{
 assert.equal(arkAPIKey({VOLCENGINE_API_KEY:'synthetic-current'}),'synthetic-current');
 assert.equal(arkAPIKey({ARK_API_KEY:'synthetic-current',VOLCENGINE_API_KEY:'synthetic-current'}),'synthetic-current');
 assert.equal(arkAPIKey({ARK_API_KEY:'',VOLCENGINE_API_KEY:'synthetic-current'}),'synthetic-current');
 assert.throws(()=>arkAPIKey({ARK_API_KEY:'synthetic-old',VOLCENGINE_API_KEY:'synthetic-current'}),error=>error.message==='conflicting_ark_api_keys');
});
