const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8')
const worker = read('ib-sw.js')
const html = read('index.html')
assert.equal(JSON.parse(html.match(/var _IB_SW_TPL=("(?:\\.|[^"\\])*");/)[1]), worker)
const snippets = [...html.matchAll(/<pre[^>]*>(\/\* InternalBeyond Mobile — ib-sw\.js[\s\S]*?)<\/pre>/g)]
assert.equal(snippets.length, 2)
for (const [,snippet] of snippets)
  assert.equal(snippet.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&'), worker)

const events = {}, deleted = []
const origin = 'https://example.invalid'
let finish
const pending = new Promise(resolve => {finish = resolve})
const caches = {
  keys: async () => ['ib-cache-v2','ib-cache-v3','another-app'],
  delete: async key => deleted.push(key),
  open: async () => ({put: () => pending}),
  match: async (_,opts) => opts.cacheName
}
let online = true
vm.runInNewContext(worker, {
  self: {clients:{claim:async()=>{}},location:{origin},addEventListener:(key,fn)=>events[key]=fn},
  caches, URL, Response, setTimeout, clearTimeout,
  fetch: async () => {if (!online) throw Error('offline'); return new Response('fresh')}
})
require('node:test')('worker templates, cache ownership and delayed writes',async () => {
  let lifetime, response
  const event = {waitUntil:p=>lifetime=p, respondWith:p=>response=p,
    request:{method:'GET',url:origin+'/asset.js'}}
  events.activate(event)
  await lifetime
  assert.deepEqual(deleted,['ib-cache-v2'])
  lifetime = undefined
  events.fetch(event)
  assert.equal(await (await response).text(),'fresh')
  assert(lifetime)
  let done = false
  lifetime.then(()=>done=true)
  await new Promise(setImmediate)
  assert.equal(done,false)
  finish()
  await lifetime
  online=false
  events.fetch(event)
  assert.equal(await response,'ib-cache-v3')
})
