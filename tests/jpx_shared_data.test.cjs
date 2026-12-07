'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const create=new Function(fs.readFileSync(path.join(__dirname,'../src/shared-data.js'),'utf8')+';return createJpxSharedData;')();
function native(seed={}) { const data=new Map(Object.entries(seed));return {get length(){return data.size;},key:i=>[...data.keys()][i]??null,getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,String(value)),removeItem:key=>data.delete(key)}; }
function setup(){
 const data=new Map(),listeners=[],pending=[];let tick=Date.parse('2026-11-08T12:00:00Z'),id=0,denied=null;const gets=[];
 function host(origin,seed={}){const own=++id,events=[],local=native(seed);const gm={get:(k,f)=>{gets.push(k);return data.has(k)?structuredClone(data.get(k)):f;},set:(k,v)=>{if(denied&&denied(k))throw Error('denied');const old=data.get(k);data.set(k,structuredClone(v));for(const l of listeners)if(l.key===k)pending.push(()=>l.fn(k,old,v,l.own!==own));},list:()=>[...data.keys()],remove:k=>data.delete(k),listen:(key,fn)=>listeners.push({key,fn,own})};
  const shared=create({native:local,gm,origin,emit:e=>events.push(e),now:()=>tick,uuid:()=>String(++id).padStart(8,'0')});return {shared,local,events,gm};}
 return {data,host,gets,flush(){while(pending.length)pending.shift()();},deny:fn=>{denied=fn;},advance:ms=>{tick+=ms;}};
}
const main='https://hentaiverse.org',alt='https://alt.hentaiverse.org';
const record=(timestamp='2026-11-08 12:00:00',world='Persistent')=>({timestamp,world,date:timestamp.slice(0,10),revenueRecords:{totalProfit:1000,staminaCost:0,finalProfit:1000}});
const cost=(used=10,world='Persistent',date='2026-11-08')=>({used,world,date,quota:24,unitPrice:100});
async function packGzip(value){
 const stream=new Blob([JSON.stringify(value)]).stream().pipeThrough(new CompressionStream('gzip'));
 const bytes=new Uint8Array(await new Response(stream).arrayBuffer());
 let binary='';for(let o=0;o<bytes.length;o+=32768)binary+=String.fromCharCode(...bytes.subarray(o,o+32768));
 return 'gzip:'+btoa(binary);
}

test('hosts share settings but retain both original conflicting copies',async()=>{
 const h=setup(),a=h.host(main,{jpx_cfgBattle:'one',jpx_cfgBattle_isekai:'isekai',hvut_persona:'mine'});
 const b=h.host(alt,{jpx_cfgBattle:'two'});h.flush();
 assert.equal(b.shared.storage.getItem('jpx_cfgBattle'),'one');
 a.shared.storage.getItem('jpx_cfgBattle');b.shared.storage.setItem('jpx_cfgBattle','three');h.flush();
 assert.equal(a.shared.storage.getItem('jpx_cfgBattle'),'three');
 assert.equal(a.shared.storage.getItem('jpx_cfgBattle_isekai'),'isekai');
 assert.equal(a.local.getItem('jpx_cfgBattle'),'one');assert.equal(b.local.getItem('jpx_cfgBattle'),'two');
 assert.equal((await a.shared.backups()).length,2);assert.equal(b.shared.storage.getItem('hvut_persona'),null);
 assert.equal(a.events.filter(e=>e.key==='jpx_cfgBattle').length,1);
 const before=h.data.size;h.flush();assert.equal(h.data.size,before);
});

test('deleted shared settings never resurrect from old native values after reload',()=>{
 const h=setup(),a=h.host(main,{jpx_cfgStats:'{}'});a.shared.storage.removeItem('jpx_cfgStats');h.flush();
 const reload=h.host(main,{jpx_cfgStats:'{}'});assert.equal(reload.shared.storage.getItem('jpx_cfgStats'),null);
});

test('concurrent configuration edits preserve both proposed versions',async()=>{
 const h=setup(),a=h.host(main),b=h.host(alt);
 a.shared.storage.getItem('jpx_cfgBattle');b.shared.storage.getItem('jpx_cfgBattle');
 a.shared.storage.setItem('jpx_cfgBattle','one');b.shared.storage.setItem('jpx_cfgBattle','two');h.flush();
 assert.equal(a.shared.storage.getItem('jpx_cfgBattle'),'two');
 assert.deepEqual([...new Set((await a.shared.revisions()).map(x=>x.value))],['one','two']);
});

test('repeated reads and no-op writes do not reread GM or create revisions',()=>{
 const h=setup(),a=h.host(main,{jpx_cfgBattle:'{}'});
 a.shared.storage.getItem('jpx_cfgBattle');h.gets.length=0;const count=h.data.size;
 for(let i=0;i<500;i++){a.shared.storage.getItem('jpx_cfgBattle');a.shared.storage.setItem('jpx_cfgBattle','{}');}
 assert.equal(h.gets.length,0);assert.equal(h.data.size,count);
});

test('daily stamina charges are shared, deduplicated, world-isolated and prune past dates',async()=>{
 const h=setup(),a=h.host(main),b=h.host(alt);
 a.shared.recordStamina(record(),cost(20));
 b.shared.recordStamina(record('2026-11-08 12:01:00'),cost(10));
 b.shared.recordStamina(record(),cost(20));
 h.flush();
 assert.equal(a.shared.stamina('Persistent','2026-11-08'),30);
 assert.equal(b.shared.stamina('Persistent','2026-11-08'),30);
 assert.equal(a.shared.stamina('Persistent','2026-11-08',a.shared.idOf(record())),10);
 assert.equal(a.shared.stamina('Isekai','2026-11-08'),0);
 a.shared.recordStamina(record(undefined,'Isekai'),cost(7,'Isekai'));
 assert.equal(a.shared.usage('Isekai').staminaCost,7);
 h.advance(86400000);
 assert.equal(a.shared.usage('Persistent').staminaCost,0);
 b.shared.recordStamina(record('2026-11-09 01:00:00'),cost(5,'Persistent','2026-11-09'));
 assert.equal(h.data.has('jpx_shared_v1:staminaDay:Persistent:2026-11-08'),false,'previous UTC day is pruned on new write');
 assert.equal(h.data.has('jpx_shared_v1:staminaDay:Isekai:2026-11-08'),false);
 assert.equal(a.shared.usage('Persistent').staminaCost,5);
 assert.ok([...h.data.keys()].every(k=>!/:(legacyRecords|bundle|result|batch):/.test(k)),'no battle history stored in GM');
});

test('legacy stamina uses explicit maximum baseline and supports correction',()=>{
 const time=Date.parse('2026-11-08T10:00:00Z');
 const h=setup(),a=h.host(main,{jpx_staminaRecords:JSON.stringify({lastUpdate:time,staminaCost:8})}),b=h.host(alt,{jpx_staminaRecords:JSON.stringify({lastUpdate:time,staminaCost:12})});
 h.flush();assert.equal(a.shared.usage('Persistent').staminaCost,12);
 a.shared.recordStamina(record(),cost(4));
 b.shared.setBaseline('Persistent','2026-11-08',20);h.flush();
 assert.equal(a.shared.usage('Persistent').staminaCost,24);
 assert.throws(()=>a.shared.setBaseline('Persistent','2026-11-08',-1));
});

test('failed shared writes do not corrupt cache',()=>{
 const h=setup(),a=h.host(main,{jpx_cfgBattle:'old'});
 h.deny(key=>key.includes('setting:jpx_cfgBattle'));
 assert.throws(()=>a.shared.storage.setItem('jpx_cfgBattle','new'));
 assert.equal(a.shared.storage.getItem('jpx_cfgBattle'),'old');
});

test('reset prevents old settings reappearing from previously unopened hosts and clears daily stamina',()=>{
 const h=setup(),a=h.host(main,{jpx_cfgBattle:'old'});
 a.shared.recordStamina(record(),cost(10));
 a.shared.reset();
 const b=h.host(alt,{jpx_cfgBattle:'older',jpx_staminaRecords:JSON.stringify({lastUpdate:Date.parse('2026-11-08'),staminaCost:20})});
 h.flush();
 assert.equal(b.shared.storage.getItem('jpx_cfgBattle'),null);
 assert.equal(b.shared.usage('Persistent').staminaCost,0);
});

test('unsupported environments preserve native storage behavior',()=>{
 const local=native({jpx_cfgBattle:'{}'});
 const shared=create({native:local,gm:null,origin:main});
 assert.equal(shared.enabled,false);assert.equal(shared.storage,local);assert.equal(shared.hasLegacyRecords(),false);
});

test('newly created cleanup signal reaches a host that never read the key',()=>{
 const h=setup(),a=h.host(main),b=h.host(alt);
 a.shared.storage.setItem('jpx_cleanupRequest','reset-token');h.flush();
 assert.ok(b.events.some(event=>event.key==='jpx_cleanupRequest'&&event.newValue==='reset-token'));
});

test('routine settings changes do not trigger unwanted invalidations and focus refresh recovers settings',()=>{
 const h=setup(),a=h.host(main),b=h.host(alt);h.flush();
 b.shared.storage.getItem('jpx_cfgBattle');
 a.shared.storage.setItem('jpx_theme','dark');h.flush();
 assert.ok(b.events.some(e=>e.key==='jpx_theme'));
 a.shared.storage.setItem('jpx_cfgBattle','new');
 b.shared.refresh();
 assert.equal(b.shared.storage.getItem('jpx_cfgBattle'),'new');
});

test('failed legacy stamina write keeps migration incomplete for retry',()=>{
 const h=setup(),seed={jpx_staminaRecords:JSON.stringify({lastUpdate:Date.parse('2026-11-08'),staminaCost:15})};
 h.deny(key=>key.includes('legacyStamina:'));assert.throws(()=>h.host(main,seed));
 assert.ok(![...h.data.keys()].some(key=>key.includes('settingsMigrated:')));
 h.deny(null);const a=h.host(main,seed);assert.equal(a.shared.usage('Persistent').staminaCost,15);
});

test('configuration recovery slots remain bounded after repeated edits',async()=>{
 const h=setup(),a=h.host(main),b=h.host(alt);
 for(let i=0;i<100;i++){a.shared.storage.setItem('jpx_cfgBattle','main-'+i);b.shared.storage.setItem('jpx_cfgBattle','alt-'+i);}
 h.flush();
 const revisions=await a.shared.revisions();
 assert.equal(revisions.length,4);
 assert.ok(revisions.some(row=>row.value==='main-99'));assert.ok(revisions.some(row=>row.value==='alt-99'));
});

const bytes=h=>[...h.data.values()].reduce((sum,value)=>sum+JSON.stringify(value).length,0);
test('compaction packs recovery copies after migration and restores them on read',async()=>{
 const big=JSON.stringify({rules:Array.from({length:200},(_,i)=>({type:'item',name:'Health Potion',conditions:[{key:'pHP',value:[0,i/200]}]}))});
 const h=setup(),a=h.host(main,{jpx_cfgBattle:big}),b=h.host(alt);h.flush();
 a.shared.storage.setItem('jpx_cfgBattle',big+' ');b.shared.storage.setItem('jpx_cfgBattle',big+'  ');h.flush();
 const revisions=await a.shared.revisions(),backups=await a.shared.backups(),before=bytes(h);
 await a.shared.compact();
 assert.ok(bytes(h)<before/3,'packed copies are much smaller');
 assert.ok([...h.data.entries()].filter(([k])=>k.includes(':revision:')||k.includes(':legacy:')).every(([,v])=>v.packed&&!('value' in v)&&!('values' in v)));
 const canon=v=>v&&typeof v==='object'?Array.isArray(v)?v.map(canon):Object.fromEntries(Object.keys(v).sort().map(k=>[k,canon(v[k])])):v;
 const sort=rows=>rows.map(row=>JSON.stringify(canon(row))).sort();
 assert.deepEqual(sort(await a.shared.revisions()),sort(revisions));assert.deepEqual(sort(await b.shared.backups()),sort(backups));
 assert.equal(b.shared.storage.getItem('jpx_cfgBattle'),big+'  ');
});

test('large shared settings compress synchronously and pre-existing settings pack on compaction',async()=>{
 const lib=JSON.stringify({version:1,entries:Array.from({length:60},(_,i)=>({id:'id-'+i,title:'策略 '+i+' 🐱',mode:'TwoHanded_General',config:{battleVersion:20251216,TwoHanded_General:{rules:[{type:'cast',spellName:'Great Cleave',conditions:[{key:'activeMonsters',value:[1,10]}]}]}}}))});
 const h=setup(),a=h.host(main),b=h.host(alt);
 a.shared.storage.setItem('jpx_configLibrary_v1',lib);h.flush();
 const stored=h.data.get('jpx_shared_v1:setting:jpx_configLibrary_v1').value;
 assert.match(stored,/^lz1:/);
 assert.ok(stored.length<lib.length*0.4,'compressed config library should be much smaller');
 assert.equal(b.shared.storage.getItem('jpx_configLibrary_v1'),lib);
 assert.equal(h.host(alt).shared.storage.getItem('jpx_configLibrary_v1'),lib);

 h.data.set('jpx_shared_v1:setting:jpx_configLibrary_v1',{value:lib,source:main});
 h.data.delete('jpx_shared_v1:settingsPacked_v1');
 await a.shared.compact();
 assert.match(h.data.get('jpx_shared_v1:setting:jpx_configLibrary_v1').value,/^lz1:/);
 assert.equal(h.host(alt).shared.storage.getItem('jpx_configLibrary_v1'),lib);
});

test('legacy GM battle archive extracts accurately and purges once all migrated origins unpack or expire',async()=>{
 const h=setup(),a=h.host(main),prefix='jpx_shared_v1:';
 const first={...record('2026-11-07 10:00:00'),note:'旧记录 🐱'};
 const second={...record('2026-11-08 11:00:00'),sharedResult:'002'};
 const deleted=record('2026-11-07 11:00:00');
 const bundleRec={...record('2026-11-06 09:00:00'),sharedResult:'001'};
 const id2=a.shared.idOf(second),k2=prefix+'result:'+encodeURIComponent(id2);
 h.data.set(prefix+'recordsMigrated:'+encodeURIComponent(main),true);
 h.data.set(prefix+'recordsMigrated:'+encodeURIComponent(alt),true);
 h.data.set(prefix+'legacyRecords:'+encodeURIComponent(main),{origin:main,records:await packGzip([first,deleted])});
 h.data.set(prefix+'bundle:001',{order:'001',count:1,events:await packGzip([{order:'001',id:a.shared.idOf(bundleRec),record:bundleRec}])});
 h.data.set(k2,{order:'002',id:id2,record:await packGzip(second),stamina:cost(18)});
 h.data.set(prefix+'day:Persistent:2026-11-08:'+encodeURIComponent(id2),k2);
 h.data.set(prefix+'batch:003',{order:'003',type:'delete',ids:await packGzip([a.shared.idOf(deleted)])});
 h.data.set(prefix+'recordsCompressed_v1',true);

 assert.equal(a.shared.hasLegacyRecords(),true);
 assert.equal(a.shared.stamina('Persistent','2026-11-08'),18,'legacy today stamina stays readable pre-migration');
 const extracted=await a.shared.extractLegacyRecords();
 assert.deepEqual(extracted.records.map(r=>r.timestamp).sort(),['2026-11-06 09:00:00','2026-11-07 10:00:00','2026-11-08 11:00:00']);
 assert.equal(extracted.records.find(r=>r.timestamp==='2026-11-07 10:00:00').note,'旧记录 🐱');
 assert.equal(extracted.staminaEntries.length,1);
 for(const item of extracted.staminaEntries)a.shared.recordStamina(item.record,item.stamina);

 // First host unpacks: alt has not unpacked yet, so GM keys stay until alt unpacks or 7 days pass.
 assert.equal(a.shared.markLegacyRecordsUnpacked(),false);
 assert.equal(a.shared.hasLegacyRecords(),true);

 const b=h.host(alt);
 assert.equal(b.shared.hasLegacyRecords(),true);
 assert.equal(b.shared.markLegacyRecordsUnpacked(),true);
 assert.equal(a.shared.hasLegacyRecords(),false);
 assert.ok([...h.data.keys()].every(k=>!/:(legacyRecords|bundle|result|batch|day|recordsMigrated|recordsUnpacked|recordsCompressed_v1|bundlesMerged_v1|archivePruned_v1|recordsRevision):?/.test(k)));
 assert.equal(a.shared.usage('Persistent').staminaCost,18,'today stamina persists after purge');
});

test('single-origin legacy GM archive purges immediately on unpack',async()=>{
 const h=setup(),a=h.host(main),prefix='jpx_shared_v1:';
 h.data.set(prefix+'recordsMigrated:'+encodeURIComponent(main),true);
 h.data.set(prefix+'legacyRecords:'+encodeURIComponent(main),{origin:main,records:await packGzip([record()])});
 assert.equal((await a.shared.extractLegacyRecords()).records.length,1);
 assert.equal(a.shared.markLegacyRecordsUnpacked(),true);
 assert.equal(a.shared.hasLegacyRecords(),false);
});
