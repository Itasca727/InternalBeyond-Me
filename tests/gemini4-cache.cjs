'use strict';
// No HTTP client, API keys, or browser required. Run on patched index.html.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const path=process.argv[2];
if(!path)throw Error('Usage: node tests/gemini4-cache.cjs /path/to/patched/index.html');
const s=fs.readFileSync(path,'utf8').replace(/\r\n/g,'\n');
function between(a,b){const i=s.indexOf(a);assert(i>=0,a);const j=s.indexOf(b,i+a.length);assert(j>i,b);return s.slice(i,j);}
function line(a){const x=s.split('\n').find(l=>l.includes(a));assert(x,a);return x;}
const helpers=between('/* Gemini 4 paid cache writes:', 'async function callAI(cfg,hist,sys,onDelta,signal,pa){');
const branch=between("  }else if(fmt==='gemini'){\n    url=ep.indexOf", "  }else{\n    url=_zpM").replace(/^  }else if\(fmt==='gemini'\)\{/, '');
const grab=between('  const _u={i:0,o:0,cr:0,cw:0,seen:false};','  const _tkAny=');
const record=line('async function _tkRecord(cfg,u)');
const cost=line('function _tkCostM(a,p)');
const context=vm.createContext({console:{info(){}},Date,JSON,Math,Number, String, _ibOaiCacheDiagM(){},_ibCacheHintM(){},_histFor:(fmt,h)=>h,_effPickM:()=>null,_tkLoad:async()=>context.doc,_tkSave(){},_tkwDraw(){},_cfgFmtM:cfg=>cfg.provider==='custom'?( /generateContent|generativelanguage\.googleapis\.com/i.test(cfg.endpoint)?'gemini':'openai'):cfg.provider,doc:{records:[]},fetch(){throw Error('network forbidden')}});
vm.runInContext(helpers+'\n'+cost+'\n'+record+`\nfunction request(cfg,model,ep,stream){let url,body;const hist=[{role:'user',parts:[{text:'sample'}]}],maxT=256,pa=null,fmt='gemini',sys='static',useWS=true;let _effSent='';${branch}\nreturn {url,body:JSON.parse(body)};}\nfunction parse(cfg,model,url,fmt,events){${grab}\nfor(const event of events)_grabU(event);return {i:_u.i,cr:_u.cr,cw:_u.cw,o:_u.o,seen:_u.seen};}`,context);
const clone=x=>JSON.parse(JSON.stringify(x));
const ep='https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent';
const cfg={provider:'gemini',apiKey:'MOCK',promptCache:false};
const call=(m,stream,c=cfg,e=ep)=>clone(context.request(c,m,e,stream));
let passed=0;function test(name,f){f();passed++;console.log('PASS',name)}
for(const stream of [false,true]){
  for(const model of ['gemini-4-neon','gemini-4-carbon','gemini-4-hydrogen','gemini-4.1-preview','gemini-helium'])test(`${model} OFF ${stream?'SSE':'JSON'}`,()=>{const r=call(model,stream);assert.deepEqual(r.body.cacheControl,{mode:'OFF'});assert.equal(r.body.generationConfig.maxOutputTokens,256);assert.equal(r.body.generationConfig.cacheControl,undefined);assert.equal(r.body.systemInstruction.parts[0].text,'static');assert.deepEqual(r.body.tools,[{google_search:{}}]);assert.equal(r.url.includes('streamGenerateContent'),stream)});
  for(const v of [true,undefined,null])test(`default ${String(v)} ${stream}`,()=>assert(!('cacheControl' in call('gemini-4-neon',stream,{...cfg,promptCache:v}).body)));
  for(const m of ['gemini-2.0-flash','gemini-2.5-pro','gemini-3.8-flash','gemini-40','gpt-5','claude-sonnet'])test(`legacy ${m} ${stream}`,()=>assert(!('cacheControl' in call(m,stream).body)));
}
test('fixed URL overrides stale model',()=>{assert(!('cacheControl' in call('gemini-4-neon',false,cfg,ep.replace('{model}','gemini-3.8-flash')).body));assert.deepEqual(call('gemini-3.8-flash',false,cfg,ep.replace('{model}','gemini-4-neon')).body.cacheControl,{mode:'OFF'})});
test('native custom relay',()=>assert.deepEqual(call('gemini-4-neon',true,{...cfg,provider:'custom'},'https://example.invalid/models/{model}:generateContent').body.cacheControl,{mode:'OFF'}));
const usage=(p)=>({usageMetadata:p});
const parse=(events,m='gemini-4-neon',fmt='gemini')=>clone(context.parse(cfg,m,ep.replace('{model}',m),fmt,events));
test('Gemini 4 OFF still reads cache',()=>assert.deepEqual(parse([usage({promptTokenCount:20000,cachedContentTokenCount:18000,candidatesTokenCount:700,thoughtsTokenCount:300})]),{i:2000,cr:18000,cw:0,o:1000,seen:true}));
test('missing write counter not inferred',()=>assert.deepEqual(parse([usage({promptTokenCount:20000,candidatesTokenCount:1000})]),{i:20000,cr:0,cw:0,o:1000,seen:true}));
test('partial/repeated SSE snapshots',()=>assert.deepEqual(parse([usage({promptTokenCount:20000,cachedContentTokenCount:18000}),usage({candidatesTokenCount:50}),usage({candidatesTokenCount:50}),usage({candidatesTokenCount:700,thoughtsTokenCount:300}),{}]),{i:2000,cr:18000,cw:0,o:1000,seen:true}));
test('explicit zero and clamp',()=>{assert.equal(parse([usage({promptTokenCount:10,cachedContentTokenCount:30})]).cr,10);assert.equal(parse([usage({promptTokenCount:10,cachedContentTokenCount:9}),usage({cachedContentTokenCount:0})]).cr,0)});
test('legacy Gemini usage unchanged',()=>assert.deepEqual(parse([usage({promptTokenCount:1000,cachedContentTokenCount:800,candidatesTokenCount:50,thoughtsTokenCount:20})],'gemini-3.8-flash'),{i:200,cr:800,cw:0,o:70,seen:true}));
test('Anthropic usage unchanged',()=>assert.deepEqual(parse([{usage:{input_tokens:200,cache_read_input_tokens:800,cache_creation_input_tokens:100,output_tokens:50}}],'claude','anthropic'),{i:200,cr:800,cw:100,o:50,seen:true}));
test('OpenAI usage unchanged',()=>assert.deepEqual(parse([{usage:{prompt_tokens:1000,prompt_tokens_details:{cached_tokens:800},completion_tokens:50}}],'gpt-5','openai'),{i:200,cr:800,cw:0,o:50,seen:true}));
const p={i:1,o:5};const near=(a,b)=>assert(Math.abs(a-b)<1e-12,`${a} != ${b}`);
const g4={g4:1,g4off:0,t:Date.UTC(2027,0,12),i:2000,cr:18000,cw:0,o:1000};
test('G4 known subtotal and unknown write',()=>{near(context._tkCostM(g4,p),.0079);assert(context._ibG4UnknownM(g4));assert(!context._ibG4UnknownM({...g4,g4off:1}));assert(!context._ibG4UnknownM({...g4,t:Date.UTC(2027,0,11)}));assert(!context._ibG4UnknownM({...g4,i:0}))});
test('legacy read and 1h write unchanged',()=>{near(context._tkCostM({i:2000,cr:18000,cw:0,o:1000},p),.0088);near(context._tkCostM({i:1000,cr:1000,cw:2000,h:1,o:0},p),.0051)});
test('mixed aggregate equals individual costs',()=>{const old={i:1000,cr:1000,cw:2000,h:1,o:0};const a={i:0,cr:0,cw:0,cwh:0,o:0};for(const r of [g4,old]){for(const k of ['i','cr','cw','o'])a[k]+=r[k]||0;if(r.h)a.cwh+=r.cw||0;context._ibG4AggM(a,r)}near(context._tkCostM(a,p),context._tkCostM(g4,p)+context._tkCostM(old,p));assert(a.g4wu)});
test('ledger flags unknown write premium',()=>assert(s.includes('G4写入溢价未知')));
// Exercise production transport, SSE decoder, image generation and ledger together.
// https://aistudio.google.com/docs/caching#gemini-4-caching-pricing-changes
// Google specifies the date. Midnight UTC is the app's estimate, not a billing SLA.
const boundary=Date.UTC(2027,0,12);
let now=boundary, respond;
const calls=[];
Object.assign(context,{
  TextDecoder,AbortController,URL,setTimeout,clearTimeout,
  Date:class extends Date{static now(){return now}},
  PROVIDERS:{gemini:{format:'gemini'},anthropic:{format:'anthropic'},custom:{}},
  _SYS_SPLIT_M:'--split--',_chatMaxTokensM:()=>256,loadOUT:async()=>{},
  _srchMakeM:()=>({cid(){},feed(){},full(){},end(){}}),
  _effRejM:()=>true,_effWarnM(){},_xHostM:url=>new URL(url).host,_xRouteM:{},_xNameM:()=> 'Gemini',
  fetch:async (url,opts)=>{
    assert.equal(opts.method,'POST');
    calls.push({url,body:JSON.parse(opts.body)});
    assert.equal(calls.length,1,'unexpected retry');
    return respond();
  }
});
vm.runInContext([
  between('function sseFeed(','function memVisibleTo('),
  between('function _sseErrM(','function _visionDeadGetM('),
  between('async function _apiPostM(','async function _xAltM('),
  between('function _cfgFmtM(','var _MODEL_FAM_ORDER='),
  between('async function callAI(cfg,hist,sys,onDelta,signal,pa){','const _WS_CONT_PROMPT_M='),
  between('async function _wsExecImageGen(','function _ibImgSlotsM(')
].join('\n'),context);
const model='gemini-4-neon';
const opts={...cfg,model,endpoint:ep,streaming:false};
const content=part=>({candidates:[{content:{parts:[part]}}]});
const counts={promptTokenCount:100,cachedContentTokenCount:75,candidatesTokenCount:6,thoughtsTokenCount:2};
const chat=(c,cb=()=>{})=>context.callAI(c,[{role:'user',parts:[{text:'hello'}]}],'system',cb);
async function check(name,reply,run){
  calls.length=0;context.doc.records=[];respond=reply;
  await run();
  assert.equal(calls.length,1);
  console.log('PASS',name);passed++;
}
async function paths(){
  for(const [m,flag,off] of [[model,false,true],[model,true,false],['gemini-2.5-flash-image',false,false]]){
    await check('image '+m+' '+flag,()=>Response.json({...content({inlineData:{mimeType:'image/png',data:'AQID'}}),...usage(counts)}),async()=>{
      const out=await context._wsExecImageGen({...opts,imageGenModel:m,promptCache:flag},'sample');
      assert.equal(out.dataUrl,'data:image/png;base64,AQID',out.reason);
      const [{url,body}]=calls;
      assert.equal(new URL(url).pathname,'/v1beta/models/'+m+':generateContent');
      assert.deepEqual(body.generationConfig,{responseModalities:['TEXT','IMAGE']});
      assert.deepEqual(body.cacheControl,off?{mode:'OFF'}:undefined);
      await new Promise(setImmediate);
      const [row]=context.doc.records;
      assert.equal(context.doc.records.length,1);assert.equal(row.m,m);assert.equal(row.cr,m===model?75:0);
      assert.equal(row.g4off,m===model?Number(off):undefined);
    });
  }
  for(const [status,field] of [[400,'cacheControl'],[422,'cache_control']]){
    const error=()=>Response.json({error:{message:'unsupported '+field+' thinkingLevel'}},{status});
    for(const streaming of [false,true])await check((streaming?'SSE':'JSON')+' rejection '+status,error,async()=>{
      context._effPickM=()=> 'high';
      try{await assert.rejects(chat({...opts,streaming}),new RegExp('HTTP '+status+'.*未取消关闭写入设置重试'))}
      finally{context._effPickM=()=>null}
      assert.equal(calls[0].url.includes('streamGenerateContent'),streaming);
      assert.deepEqual(calls[0].body.cacheControl,{mode:'OFF'});
      assert.equal(context.doc.records.length,0);
    });
    await check('image rejection '+status,error,async()=>{
      const out=await context._wsExecImageGen({...opts,imageGenModel:model},'sample');
      assert.equal(out.ok,false);assert.match(out.reason,new RegExp(status+'.*'+field));
      assert.deepEqual(calls[0].body.cacheControl,{mode:'OFF'});
      assert.equal(context.doc.records.length,0);
    });
  }
  for(const m of [model,'gemini-2.5-flash']){
    await check('fragmented SSE '+m,()=>{
      const events=[{...content({text:'你'}),...usage({promptTokenCount:100,cachedContentTokenCount:75})},
        {...content({text:'好'}),...usage({candidatesTokenCount:3})},usage(m===model?{candidatesTokenCount:6,thoughtsTokenCount:2}:counts)];
      events.push(events.at(-1));
      const bytes=new TextEncoder().encode(events.map(e=>'data: '+JSON.stringify(e)).join('\r\n\r\n'));
      return new Response(new ReadableStream({start(c){for(const b of bytes)c.enqueue(Uint8Array.of(b));c.close()}}));
    },async()=>{
      const parts=[];
      const result=await chat({...opts,model:m,streaming:true},t=>parts.push(t));
      assert.deepEqual(parts,['你','你好']);assert.equal(result.t,'你好');
      assert.match(calls[0].url,/:streamGenerateContent\?.*alt=sse/);
      assert.deepEqual(calls[0].body.cacheControl,m===model?{mode:'OFF'}:undefined);
      assert.deepEqual(clone(result.u),{i:25,cr:75,cw:0,o:8});
      await new Promise(setImmediate);
      assert.equal(context.doc.records.length,1);
      assert.equal(context.doc.records[0].g4,m===model?1:undefined);
    });
  }
  for(const dt of [-1,0,1])for(const flag of [true,false]){
    now=boundary+dt;
    await check('JSON UTC '+dt+' cache '+flag,()=>Response.json({...content({text:'ok'}),...usage(counts)}),async()=>{
      const result=await chat({...opts,promptCache:flag});
      assert.equal(result.t,'ok');
      await new Promise(setImmediate);
      const [row]=context.doc.records;
      assert.equal(row.t,now);assert.equal(row.cw,0);
      assert.equal(context._ibG4UnknownM(row),flag&&dt>=0);
      near(context._tkCostM(row,p),(25+75*.05+8*5)/1e6);
    });
  }
  for(const dt of [-1,0,1]){
    now=boundary+dt;
    await check('legacy JSON UTC '+dt,()=>Response.json({...content({text:'ok'}),...usage(counts)}),async()=>{
      const result=await chat({...opts,model:'gemini-2.5-flash',promptCache:true});
      assert.equal(result.t,'ok');
      assert(!('cacheControl' in calls[0].body));
      await new Promise(setImmediate);
      assert.equal(context.doc.records.length,1);
      const [row]=context.doc.records;
      assert.equal(row.g4,undefined);
      assert.equal(context._ibG4UnknownM(row),false);
      near(context._tkCostM(row,p),(25+75*.1+8*5)/1e6);
    });
  }
  context.doc.records=[];
}
(async()=>{await paths();await context._tkRecord({...cfg,model:'gemini-4-neon',endpoint:ep,cacheTtl1h:true},{i:2000,cr:18000,cw:0,o:1000});await context._tkRecord({provider:'anthropic',model:'claude',cacheTtl1h:true},{i:1,cr:2,cw:3,o:4});const [a,b]=context.doc.records;assert.equal(a.g4,1);assert.equal(a.g4off,1);assert(!a.h);assert.equal(b.h,1);assert(!b.g4);console.log('PASS ledger persistence');console.log(`${passed+1} checks passed; no network/API calls`);})().catch(e=>{console.error(e);process.exitCode=1});
