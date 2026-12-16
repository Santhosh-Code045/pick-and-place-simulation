'use strict'
// A shared URL is a self-contained copy, never an ID that grants write access.
globalThis.ProgramFile=(()=>{
  const format='pallet-ladder-v1'
  function clean(record){
    const {name,ladder}=record
    if(typeof name!=='string'||name.length>80||!Array.isArray(ladder)||ladder.length>250)throw Error('Invalid ladder file.')
    let total=0
    const numeric=n=>n===null||Number.isFinite(n)
    const safe=ladder.map(({label,branches,out,value})=>{
      if(typeof label!=='string'||label.length>100||!Array.isArray(branches)||branches.length>60||
          !(out===''||CellPLC.write.includes(out))||!numeric(value))throw Error('Invalid rung in program.')
      const paths=branches.map(branch=>{
        if(!Array.isArray(branch)||branch.length>60||(total+=branch.length)>2000)throw Error('Invalid branch in program.')
        return branch.map(({tag,op,value})=>{
          if(!(tag===''||CellPLC.read.includes(tag))||!['NO','NC','=','<>','<','>','<=','>='].includes(op)||!numeric(value))
            throw Error('Invalid contact in program.')
          return {tag,op,value}
        })
      })
      return {label,branches:paths,out,value}
    })
    return {name:name.trim().slice(0,64)||'Imported program',ladder:safe}
  }
  async function encode(record){
    const json=JSON.stringify({format,...clean(record)})
    const stream=new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'))
    const bytes=new Uint8Array(await new Response(stream).arrayBuffer())
    if(bytes.length>12000)throw Error('Program too large for a link. Use Export all instead.')
    return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
  }
  async function decode(data){
    if(data.length>16000||!/^[A-Za-z0-9_-]+$/.test(data))throw Error('Invalid link.')
    const bytes=Uint8Array.from(atob(data.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
    const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
    const chunks=[]
    let size=0
    while(true){
      const {done,value}=await reader.read()
      if(done)break
      if((size+=value.length)>300000){await reader.cancel();throw Error('Program too large.')}
      chunks.push(value)
    }
    const parsed=JSON.parse(await new Blob(chunks).text())
    if(parsed.format!==format)throw Error('Unknown link format.')
    return clean(parsed)
  }
  return {clean,encode,decode,format}
})()

globalThis.createLibrary=function({db,save,editor,terminal,download,historyChanged}){
  const $=id=>document.getElementById(id)
  const ui=$('library'),name=$('programName'),list=$('programList')
  const template={name:'Factory default',ladder:CellPLC.standard,text:'Protected original'}
  const publicSite='https://palletizing-lab-045.heroicmyna128.chatgpt.site/'
  let trash=false,entries=[],revision=0
  name.value=localStorage.ladderName||'My ladder'
  name.oninput=()=>localStorage.ladderName=name.value
  function message(text='',fail=false){
    $('libraryStatus').textContent=text
    $('libraryStatus').classList.toggle('fail',fail)
  }
  function store(ladder,text,title=name.value){
    save({date:new Date().toLocaleString(),name:title.trim()||'My ladder',text,mode:'Ladder',ladder:structuredClone(ladder)})
  }
  function saved(e){
    if(e.text!=='Autosave')terminal('ok',e.name+' · saved to Programs')
    if(ui.open)refresh()
  }
  function open(record){
    if(ui.open)ui.close()
    name.value=record===template?'My ladder':record.name||'Recovered ladder'
    localStorage.ladderName=name.value
    editor.restore(record.ladder)
    $('workspace').scrollIntoView({block:'nearest'})
  }
  function button(label,action,cls=''){
    const b=document.createElement('button')
    b.textContent=label;b.onclick=action;b.className=cls
    return b
  }
  function change(key,remove=false){
    if(remove&&!confirm('Permanently delete this version from this browser? This cannot be undone.'))return
    const tx=db.result.transaction('events','readwrite')
    const table=tx.objectStore('events')
    const request=table.get(key)
    request.onsuccess=()=>{
      const record=request.result
      if(!record?.ladder)return
      if(remove&&record.trashed)table.delete(key)
      else if(!remove)table.put({...record,trashed:!trash},key)
    }
    tx.oncomplete=()=>{
      message(remove?'Version deleted.':trash?'Version returned to Programs.':'Version moved to Trash. You can recover it there.')
      historyChanged();refresh()
    }
    tx.onerror=()=>message('Could not update this program.',true)
  }
  function render(){
    const filter=$('filter').value.trim().toLowerCase()
    const records=entries.filter(r=>!!r.trashed===trash)
    $('trash').textContent=trash?'Back to programs':'Trash ('+entries.filter(r=>r.trashed).length+')'
    $('backUp').disabled=!entries.some(r=>!r.trashed)
    if(!trash)records.unshift(template)
    list.replaceChildren()
    for(const r of records){
      if(!r.name.toLowerCase().includes(filter))continue
      const row=document.createElement('div'),meta=document.createElement('div')
      const title=document.createElement('b'),detail=document.createElement('small')
      meta.className='meta';title.textContent=r.name
      detail.textContent=[r.text,r.ladder.length+' rungs',r.date].filter(Boolean).join(' · ')
      meta.append(title,detail);row.append(meta)
      if(trash){
        row.append(button('Recover',()=>change(r.key)),button('Delete forever',()=>change(r.key,true),'danger'))
      }else{
        row.append(button('Open',()=>open(r)),button('Share',()=>share(r)))
        if(r===template)row.className='pinned'
        else row.append(button('Delete',()=>change(r.key),'danger'))
      }
      list.append(row)
    }
    if(!list.childElementCount)list.textContent=filter?'No matching programs.':'Trash is empty.'
  }
  function refresh(){
    if(!ui.open||db.readyState!=='done'||!db.result)return
    const token=++revision
    const cursor=db.result.transaction('events').objectStore('events').openCursor(null,'prev')
    const versions=[]
    cursor.onsuccess=()=>{
      if(token!==revision)return
      const row=cursor.result
      if(!row){entries=versions;render();return}
      const r=row.value
      if(r.ladder)versions.push({...r,key:row.key,name:r.name||'Earlier ladder #'+row.key})
      row.continue()
    }
    cursor.onerror=()=>message('Unable to load your program library.',true)
  }
  $('programs').onclick=()=>{
    trash=false;message();$('filter').value=''
    ui.showModal();refresh()
  }
  $('saveVersion').onclick=()=>store(editor.snapshot(),'Saved copy')
  $('filter').oninput=render
  $('trash').onclick=()=>{trash=!trash;message();$('filter').value='';render()}
  $('backUp').onclick=()=>{
    const programs=entries.filter(r=>!r.trashed).reverse().map(({name,ladder,date})=>({name,ladder,date}))
    download('ladder-programs.json',JSON.stringify({format:ProgramFile.format,programs},null,2))
  }
  $('importBtn').onclick=()=>$('importFile').click()
  $('importFile').onchange=async e=>{
    const file=e.target.files[0]
    if(!file)return
    e.target.value=''
    try{
      if(file.size>25e6)throw Error()
      const data=JSON.parse(await file.text())
      const records=Array.isArray(data)?data.filter(r=>r.ladder).map(r=>({...r,name:r.name||'Earlier ladder'})):data.programs
      if(!Array.isArray(records)||!records.length)throw Error()
      const incoming=records.map(ProgramFile.clean)
      const tx=db.result.transaction('events','readwrite')
      for(const record of incoming)tx.objectStore('events').add({...record,text:'Imported',date:new Date().toLocaleString(),mode:'Ladder'})
      tx.oncomplete=()=>{
        trash=false;$('filter').value=''
        message('Imported '+incoming.length+' versions. Existing programs are unchanged.')
        historyChanged();refresh()
      }
      tx.onabort=()=>message('Import failed. Check available storage.',true)
    }catch{message('Choose a valid program backup or history JSON file under 25 MB.',true)}
  }
  async function share(r){
    try{
      const code=await ProgramFile.encode(r)
      $('sharingName').textContent=r.name
      $('shareURL').value=publicSite+'#ladder='+code
      $('copyNote').textContent=''
      $('shareDialog').showModal()
    }catch(e){message(e.message,true)}
  }
  $('labURL').onclick=async()=>{
    try{
      await navigator.clipboard.writeText(publicSite)
      message('Lab link copied. No personal programs included.')
    }catch{message(publicSite)}
  }
  $('copyURL').onclick=async()=>{
    try{
      await navigator.clipboard.writeText($('shareURL').value)
      $('copyNote').textContent='Link copied.'
    }catch{
      $('shareURL').select()
      $('copyNote').textContent='Copy the selected link using your browser.'
    }
  }
  async function receive(){
    if(!location.hash.startsWith('#ladder='))return
    const code=location.hash.slice(8)
    history.replaceState(null,'',location.pathname+location.search)
    try{
      const received=await ProgramFile.decode(code)
      $('incomingName').textContent=received.name
      const errors=CellPLC.validate(received.ladder).filter(e=>e.level==='error')
      $('incomingInfo').textContent=received.ladder.length+' rungs · '+(errors.length?errors.length+' errors to fix before running':'Ready to review')
      $('acceptCopy').onclick=()=>{
        store(received.ladder,'Shared copy',received.name)
        $('receive').close();open(received)
      }
      $('receive').showModal()
    }catch{terminal('error','Invalid or incomplete program link. Your ladder is unchanged.')}
  }
  window.addEventListener('hashchange',receive)
  receive()
  return {open,refresh,store,saved}
}
