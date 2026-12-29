import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const src = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const storage = src('project-storage.js');
const key = 'obsidian-athena.projects.v1';
const project = (id, name, revision) => ({
  format:'obsidian-athena-project', version:1, id, name, revision,
  diagnostic:{turns:[],root:null,rootApproved:false,draft:null,approved:null}
});
function folder(file) {
  return {
    name:file.name, file, writes:0, queryPermission:async()=> 'granted',
    async getFileHandle(name) {
      assert.equal(name,'athena-project.json');
      return {
        getFile:async()=>({text:async()=>JSON.stringify(this.file)}),
        createWritable:async()=>({write:async body=>{this.file=JSON.parse(body);this.writes++},close:async()=>{}})
      };
    }
  };
}

// Run the picker, document checks, persistence, draft capture and switch code with fake I/O.
async function fixture({dirty=true, legacy=false, denied=false}={}) {
  const jaz=folder(project('jaz','JAZ','j1')), sp=folder(project('sp','Spiros Tavern','s1'));
  if(legacy) jaz.file.diagnostic.workflow={brief:'Order a meal',revision:0,diagram:null,confirmedRevision:null};
  if(denied) jaz.queryPermission=async()=> 'denied';
  const local=h=>({...h.file,folder:{name:h.name,syncedRevision:h.file.revision}});
  let saved=JSON.stringify({active:'jaz',projects:{jaz:local(jaz),sp:{...local(sp),revision:dirty?'s2':'s1'}}});
  const records=new Map([['jaz',jaz],['sp',sp]]);
  const nodes=new Map();
  const node=()=>({
    hidden:true, value:'', textContent:'', children:[], listeners:{}, style:{}, dataset:{},
    addEventListener(k,f){(this.listeners[k]??=[]).push(f)},append(...items){this.children.push(...items)},
    replaceChildren(...items){this.children=items},setAttribute(){},scrollIntoView(){},querySelectorAll:()=>[],
    showModal(){this.returnValue=ctx.choice;this.listeners.close.pop()()}
  });
  const get=k=>{if(!nodes.has(k))nodes.set(k,node());return nodes.get(k)};
  const ctx=vm.createContext({
    crypto,document:{getElementById:get,createElement:node,querySelectorAll:()=>[],addEventListener(){}},
    localStorage:{getItem:k=>k===key?saved:null,removeItem(){},setItem(k,v){
      if(k!==key)return;
      if(ctx.full && JSON.parse(v).recoveries)throw Object.assign(Error('full'),{name:'QuotaExceededError'});
      saved=v;
    }},
    showDirectoryPicker:async()=>ctx.target, addEventListener(){},editor:{hidden:true},showingDiagnosticModel:false,
    indexedDB:{open(){
      const req={result:{transaction(){
        const tx={objectStore:()=>({get:id=>({result:records.get(id)}),put:(h,id)=>({result:records.set(id,h)})})};
        queueMicrotask(()=>tx.oncomplete());return tx;
      }}};
      queueMicrotask(()=>req.onsuccess());return req;
    }}
  });
  ctx.window=ctx;
  const run=code=>vm.runInContext(code,ctx);
  run(src('diagnostic-ui.js'));
  run(storage);
  await new Promise(resolve=>setImmediate(resolve));
  async function open(target=sp,choice='cancel'){
    ctx.target=target;ctx.choice=choice;
    await run('chooseFolder(true)');
    return get('storage-message').textContent;
  }
  return {ctx,open,run,get,jaz,sp,state:()=>JSON.parse(saved)};
}

test('Folder choice switches the active model, retains a downloadable snapshot after reload and never writes the target',async()=>{
  const {get,open,run,sp,state}=await fixture();
  assert.match(await open(sp,'folder'),/Opened Spiros/);
  assert.equal(state().active,'sp');
  assert.equal(get('project-name').value,sp.name);
  assert.equal(get('storage-location').value,sp.name);
  assert.equal(state().projects.sp.revision,'s1');
  assert.equal(state().recoveries[0].data.revision,'s2');
  run('saveProject({name:"Renamed"}); workspace=JSON.parse(localStorage.getItem(projectsKey)); renderRecoveries()');
  assert.equal(get('recovery-downloads').children.length,1);
  assert.equal(state().recoveries[0].data.name,sp.name);
  assert.equal(sp.writes,0);
});
test('Browser choice detaches the file and retains the browser revision without automatic writes',async()=>{
  const {open,run,sp,state}=await fixture();
  assert.match(await open(sp,'browser'),/browser only/);
  assert.equal(state().active,'sp');
  assert.equal(state().projects.sp.revision,'s2');
  assert.equal(state().projects.sp.folder,null);
  await run('saveProject({name:"Separate draft"}); queue');
  assert.equal(sp.writes,0);
  assert.equal(sp.file.revision,'s1');
});
test('Cancel and escaped dialogs keep JAZ and do not overwrite either copy',async()=>{
  const {open,sp,state,get}=await fixture();
  for(const choice of ['cancel','']) {
    assert.match(await open(sp,choice),/cancelled.*JAZ/);
    assert.equal(state().active,'jaz');
    assert.equal(state().projects.sp.revision,'s2');
    assert.equal(sp.writes,0);
    assert.match(get('conflict-description').textContent,/Spiros/);
  }
});
test('An outgoing draft is synced before switching, and switch back opens without a conflict',async()=>{
  const {get,open,sp,jaz,state}=await fixture({dirty:false});
  get('project-name').value='JAZ edited';
  await open(sp);
  assert.equal(jaz.file.name,'JAZ edited');
  assert.equal(jaz.writes,1);
  assert.equal(sp.writes,0);
  assert.match(await open(jaz),/Opened JAZ edited/);
  assert.equal(state().active,'jaz');
});
test('Older workflow form survives a round trip with no lost draft',async()=>{
  const {open,jaz,state,run}=await fixture({dirty:false,legacy:true});
  await open();
  assert.equal(state().active,'sp');
  assert.equal(jaz.file.diagnostic.problemSituation.brief,'Order a meal');
  await open(jaz);
  assert.equal(run('diagnosticState.problemSituation.brief'),'Order a meal');
});
test('Denied outgoing sync retains the draft, identifies the project and permits switching',async()=>{
  const {get,open,jaz,state}=await fixture({dirty:false,denied:true});
  get('project-name').value='JAZ draft';
  assert.match(await open(),/Opened Spiros.*JAZ draft.*browser/);
  assert.equal(jaz.writes,0);
  assert.equal(state().projects.jaz.name,'JAZ draft');
  assert.equal(state().active,'sp');
});
test('No project replacement if the recovery copy cannot be stored or the file is invalid',async()=>{
  const {ctx,open,state,sp}=await fixture();
  ctx.full=true;
  assert.match(await open(sp,'folder'),/space.*JAZ/);
  assert.equal(state().projects.sp.revision,'s2');
  ctx.full=false;
  sp.file.version=100;
  assert.match(await open(sp),/unreadable.*JAZ/);
  assert.equal(state().active,'jaz');
  assert.equal(sp.writes,0);
});
test('A copied folder with the same ID cannot silently replace the active draft',async()=>{
  const {open,get,jaz,state}=await fixture();
  const duplicate=folder(project(jaz.file.id,'Other folder','copied'));
  get('project-name').value='Local draft';
  await open(duplicate,'cancel');
  assert.equal(state().projects[jaz.file.id].name,'Local draft');
  assert.equal(jaz.writes+duplicate.writes,0);
  await open(duplicate,'folder');
  assert.equal(state().recoveries[0].data.name,'Local draft');
  assert.equal(get('project-name').value,'Other folder');
  assert.equal(jaz.writes+duplicate.writes,0);
});
test('A changed folder revision during the choice aborts the switch',async()=>{
  const {get,open,sp,state}=await fixture();
  const dialog=get('project-conflict');
  const show=dialog.showModal.bind(dialog);
  dialog.showModal=()=>{sp.file.revision='replacement';show()};
  assert.match(await open(sp,'folder'),/changed.*JAZ/);
  assert.equal(state().active,'jaz');
  assert.equal(state().projects.sp.revision,'s2');
  assert.equal(sp.writes,0);
});
