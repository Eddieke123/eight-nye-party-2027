'use client'
import {useState,useEffect,useRef} from 'react'
import {members,categories,Item,Vote} from './shared'

async function shrink(file:File){
 const image=new Image()
 image.src=URL.createObjectURL(file)
 try{
  await image.decode()
  const canvas=document.createElement('canvas')
  const ratio=Math.min(1,1440/Math.max(image.width,image.height))
  canvas.width=image.width*ratio
  canvas.height=image.height*ratio
  canvas.getContext('2d')!.drawImage(image,0,0,canvas.width,canvas.height)
  return await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(),'image/jpeg',0.8))
 }finally{URL.revokeObjectURL(image.src)}
}
function money(cents:number){
 return (cents/100).toFixed(2)
}
function ExpenseFields({item}:{item:Item}){
 return <div className="actions">
  <label>实际花费（元）<input inputMode="decimal" name="amount" placeholder="待填写" defaultValue={item.cents==null?'':money(item.cents)}/></label>
 </div>
}
function Totals({items,me,onClose}:{items:Item[],me:string,onClose?:()=>void}){
 const billable=items.filter(item=>item.category!=='其他'||item.cents!=null)
 const total=billable.reduce((sum,item)=>sum+(item.cents??0),0)
 const missing=billable.filter(item=>item.cents==null).length
 return <div id="totals">
  <div className="row"><h2>全员花费</h2><div className="row"><strong>¥{money(total)}</strong>{onClose&&<button type="button" onClick={onClose}>关闭</button>}</div></div>
  <p>已记 {billable.length-missing} 项 · {missing} 项待填（不含「其他」备忘）</p>
  {members.map(name=>{
   const paid=items.filter(item=>item.owner===name&&item.cents!=null)
   const sum=paid.reduce((value,item)=>value+(item.cents??0),0)
   return <div className={me===name?'row mine':'row'} key={name}>
    <span>{name}{me===name?'（我）':''}</span><small>{paid.length} 笔</small><b>¥{money(sum)}</b>
   </div>
  })}
 </div>
}
function QuickExpense({item,busy,save}:{item:Item,busy:boolean,save:(item:Item,data:FormData)=>Promise<boolean>}){
 const [editing,start]=useState<Item|null>(null)
 const source=editing||item
 return <form className="quick" onSubmit={async event=>{
  event.preventDefault()
  if(editing&&await save(editing,new FormData(event.currentTarget)))start(null)
 }}>
  <label>¥<input name="amount" aria-label={item.title+'花费金额'} inputMode="decimal" placeholder="填花费"
   key={source.version} onFocus={()=>start(source)} defaultValue={source.cents==null?'':money(source.cents)}/></label>
  {editing&&<div className="quickControls">
   <small>记入{editing.owner}的花费</small>
   <button type="button" disabled={busy} onClick={e=>{
    e.currentTarget.form?.reset()
    start(null)
   }}>取消</button>
   <button className="active" disabled={busy}>保存</button>
  </div>}
 </form>
}
export default function Party(){
 const [me,choose]=useState('')
 const [list,setList]=useState<Item[]>([])
 const [votes,setVotes]=useState<Vote[]>([])
 const [filter,select]=useState('全部')
 const [draft,edit]=useState<Item|null>(null)
 const [busy,lock]=useState(false)
 const [status,report]=useState('同步中…')
 const [preview,zoom]=useState('')
 const [copiedId,setCopiedId]=useState('')
 const [draftCat,setDraftCat]=useState('吃喝')
 async function copyText(id:string,text:string){
  try{
   await navigator.clipboard.writeText(text)
  }catch{
   const ta=document.createElement('textarea')
   ta.value=text;ta.style.position='fixed';ta.style.opacity='0'
   document.body.appendChild(ta);ta.select();document.execCommand('copy');ta.remove()
  }
  setCopiedId(id)
  window.setTimeout(()=>setCopiedId(cur=>cur===id?'':cur),1800)
 }
 const dialog=useRef<HTMLDialogElement>(null)
 const serial=useRef(0)
 async function refresh(){
  const current=++serial.current
  try{
   const res=await fetch('/api',{cache:'no-store'})
   if(!res.ok)throw Error()
   const data=await res.json()
   if(current!==serial.current)return
   setList(data.items)
   setVotes(data.votes)
   report('')
  }catch{report('同步失败，点此重试')}
 }
 useEffect(()=>{
  const saved=localStorage.getItem('party')
  if(saved&&members.includes(saved))choose(saved)
  refresh()
  const timer=setInterval(()=>{if(!document.hidden)refresh()},5000)
  document.addEventListener('visibilitychange',refresh)
  return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',refresh)}
 },[])
 const picker=useRef<HTMLDialogElement>(null)
 const confirmDelete=useRef<HTMLDialogElement>(null)
 const totalsDialog=useRef<HTMLDialogElement>(null)
 const [target,setTarget]=useState<Item|null>(null)
 const afterPick=useRef<((name:string)=>void)|null>(null)
 function pick(next?: (name:string)=>void){
  afterPick.current=next||null
  picker.current?.showModal()
 }
 function identify(name:string){
  choose(name)
  localStorage.setItem('party',name)
  picker.current?.close()
  afterPick.current?.(name)
  afterPick.current=null
 }
 function askDelete(item:Item){
  if(!me){
   pick(()=>showDelete(item))
   return
  }
  showDelete(item)
 }
 function showDelete(item:Item){
  setTarget(item)
  confirmDelete.current?.showModal()
 }
 const hold=useRef<{x:number,y:number,timer:number}|null>(null)
 function cancelHold(){
  if(hold.current)window.clearTimeout(hold.current.timer)
  hold.current=null
 }
 useEffect(()=>cancelHold,[])
 function startHold(event:React.PointerEvent,item:Item){
  cancelHold()
  if(!event.isPrimary||event.button!==0||(event.target as Element).closest('button,form'))return
  const timer=window.setTimeout(()=>{
   hold.current=null
   askDelete(item)
  },600)
  hold.current={x:event.clientX,y:event.clientY,timer}
 }
 function trackHold(event:React.PointerEvent){
  const point=hold.current
  if(point&&Math.hypot(event.clientX-point.x,event.clientY-point.y)>10)cancelHold()
 }
 function open(item?:Item,owner=me){
  const next=item||{id:'',title:'',category:categories.includes(filter)?filter:'吃喝',note:'',photo:'',owner,version:0,cents:null}
  edit(next)
  setDraftCat(next.category)
  dialog.current?.showModal()
 }
 async function send(action:string,item:Item,data=new FormData()){
  if(busy)return false
  lock(true)
  try{
   data.set('action',action)
   data.set('member',me)
   data.set('id',item.id)
   data.set('version',String(item.version))
   const photo=data.get('file')
   if(photo instanceof File&&photo.size)data.set('file',await shrink(photo),'party.jpg')
   const response=await fetch('/api',{method:'POST',headers:{'X-Party':'8'},body:data})
   if(!response.ok){alert((await response.json()).message||'保存失败');return false}
   if(action==='delete')confirmDelete.current?.close()
   if(action==='delete'||action==='save')dialog.current?.close()
   if(action==='save')select('全部')
   await refresh()
   return true
  }catch{alert('操作未确认，请检查网络或图片，刷新查看结果。');return false}
  finally{lock(false)}
 }
 const visible=list.filter(i=>filter==='全部'||filter===i.category)
 return <main>
 <header><button className="identity" aria-haspopup="dialog" onClick={()=>pick()}>{me||"选昵称"} ﹀</button><div className="year">2026 ✦ 2027</div>
 <div className="chase" aria-label="八人狂奔追车跨年">
  <div className="track">
   <div className="runners">
    {[
     {n:1,c:'#ff6b6b'},{n:2,c:'#ff9f43'},{n:3,c:'#edff79'},{n:4,c:'#5eead4'},
     {n:5,c:'#60a5fa'},{n:6,c:'#f472b6'},{n:7,c:'#a78bfa'},{n:8,c:'#34d399'}
    ].map(({n,c})=><div className="runner" key={n} style={{['--d' as string]:(-(n*0.09)).toFixed(2)+'s'}}>
     <img className="rhead" src={'/heads/h'+n+'.webp?v=2'} alt=""/>
     <svg className="rbody" viewBox="0 0 36 34" aria-hidden="true">
      <g className="limb armB"><path d="M18 6 L10 15" stroke="#231c3d" strokeWidth="3.2" strokeLinecap="round"/></g>
      <g className="limb legB"><path d="M18 19 L11 29 L6 28" fill="none" stroke="#231c3d" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round"/></g>
      <rect x="13" y="4" width="10" height="15" rx="4.5" fill={c} stroke="#231c3d" strokeWidth="1.8"/>
      <g className="limb legA"><path d="M18 19 L25 28 L31 27" fill="none" stroke="#231c3d" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round"/></g>
      <g className="limb armA"><path d="M18 6 L27 12" stroke="#231c3d" strokeWidth="3.2" strokeLinecap="round"/></g>
     </svg>
    </div>)}
   </div>
   <div className="carWrap" aria-hidden="true">
    <span className="puff p1"/><span className="puff p2"/><span className="puff p3"/>
    <svg className="carSvg" viewBox="0 0 78 46">
     <path d="M71 23 L78 19 L78 29 Z" fill="#fef08a" opacity=".7"/>
     <g className="carChassis">
      {/* Rear mounted spare tire */}
      <rect x="2" y="16" width="5.5" height="14" rx="2.5" fill="#231c3d"/>
      {/* Roof rack */}
      <path d="M14 6 H43 M18 6 V9 M39 6 V9" stroke="#231c3d" strokeWidth="1.8" strokeLinecap="round"/>
      {/* White boxy Jeep body */}
      <path d="M8 21 L10 10 Q11 8 14 8 L44 8 Q47 8 48 11 L51 19 L68 20 Q71 20.5 71 24 L71 33 Q71 35 68 35 L10 35 Q7 35 7 32 Z" fill="#fffdf8" stroke="#231c3d" strokeWidth="2.2" strokeLinejoin="round"/>
      {/* Windows */}
      <rect x="13" y="11" width="13" height="9" rx="1.5" fill="#bfefff" stroke="#231c3d" strokeWidth="1.5"/>
      <path d="M29 11 H44 L47 20 H29 Z" fill="#bfefff" stroke="#231c3d" strokeWidth="1.5" strokeLinejoin="round"/>
      {/* Door handle & side trim */}
      <path d="M32 24 H37 M11 30 H67" stroke="#c5bfd8" strokeWidth="1.5" strokeLinecap="round"/>
      {/* Jeep front grille & headlight */}
      <rect x="66.5" y="22.5" width="4" height="4.5" rx="1.4" fill="#fef08a" stroke="#231c3d" strokeWidth="1"/>
      <path d="M68 29 V33" stroke="#231c3d" strokeWidth="1.4"/>
      {/* Wheel arches */}
      <path d="M13 35 A8 8 0 0 1 29 35 M50 35 A8 8 0 0 1 66 35" fill="#18152e"/>
     </g>
     <g className="wheel" transform="translate(21 36)"><g className="wspin"><circle r="7.2" fill="#231c3d"/><circle r="3.2" fill="#e5e0f5"/><path d="M-4.5 0H4.5M0 -4.5V4.5" stroke="#231c3d" strokeWidth="1.4"/></g></g>
     <g className="wheel" transform="translate(58 36)"><g className="wspin"><circle r="7.2" fill="#231c3d"/><circle r="3.2" fill="#e5e0f5"/><path d="M-4.5 0H4.5M0 -4.5V4.5" stroke="#231c3d" strokeWidth="1.4"/></g></g>
    </svg>
   </div>
  </div>
  <div className="road" aria-hidden="true"><div className="dashes"/></div>
 </div>
 <div className="sky" aria-hidden="true">
   {[0,1,2].map(id=><div className="burst" key={id}>
    {Array.from({length:16},(_,i)=><i key={i} style={{transform:'rotate('+i*22.5+'deg)'}}/>)}
   </div>)}
 </div>
 <div className="ticket">12 月 31 日　/　8 人同行 <b>✦</b></div></header>
 <dialog ref={picker} aria-label="选择昵称">
  <div className="row"><strong>你是哪一位？</strong><button onClick={()=>picker.current?.close()}>取消</button></div>
  <div className="grid">{members.map(name=><button key={name} className={name===me?'active':''} onClick={()=>identify(name)}>{name}</button>)}</div>
 </dialog>
 <dialog ref={confirmDelete} aria-label="删除事项">
  <h2>删除「{target?.title}」？</h2>
  <p>这条事项、花费、附图和所有人的投票都会一并删除，无法恢复。</p>
  <div className="actions">
   <button disabled={busy} onClick={()=>confirmDelete.current?.close()}>取消</button>
   <button disabled={busy} className="no" onClick={()=>target&&send('delete',target)}>{busy?'删除中…':'确认删除'}</button>
  </div>
 </dialog>
 <nav>{['全部',...categories].map(c=><button className={filter===c?'active':''} key={c} onClick={()=>select(c)}>{c}</button>)}</nav>
 {status&&<button onClick={refresh}>{status}</button>}
 {!visible.length&&!status&&<article className="empty"><div>🪩</div><h2>{list.length?'这里还空着':'第一条，谁来开个头？'}</h2>
 <p>带点零食、准备桌游，或提个新点子。</p></article>}
 {visible.map(item=>{
  if(item.category==='其他'){
   const copyPayload=item.note?item.note:item.title
   return <article className="item noteCard" key={item.id}
     onPointerDown={event=>startHold(event,item)} onPointerMove={trackHold}
     onPointerUp={cancelHold} onPointerCancel={cancelHold} onPointerLeave={cancelHold}>
    <div className="noteHead">
     <mark>其他</mark>
     <h2>{item.title}</h2>
     <span className="noteOwner">{item.owner}</span>
    </div>
    {item.note?<p className="noteBody">{item.note}</p>:<p className="noteBody muted">暂无补充内容，点下方「编辑」填写</p>}
    {item.photo&&<img className="noteImg" alt="查看大图" src={'/api?photo='+item.photo} onClick={()=>zoom(item.photo)}/>}
    <div className="noteActs">
     <button className={copiedId===item.id?'yes':''} onClick={()=>copyText(item.id,copyPayload)}>{copiedId===item.id?'已复制 ✓':'复制内容'}</button>
     <button onClick={()=>me?open(item):pick(()=>open(item))}>编辑</button>
     <button className="no" onClick={()=>askDelete(item)}>删除</button>
    </div>
   </article>
  }
  const ballot=votes.filter(v=>v.item===item.id)
  const choice=(name:string)=>ballot.find(v=>v.member===name)?.choice||0
  const yes=ballot.filter(v=>v.choice===1).length
  const no=ballot.filter(v=>v.choice===-1).length
  return <article className="item" key={item.id}
    onPointerDown={event=>startHold(event,item)} onPointerMove={trackHold}
    onPointerUp={cancelHold} onPointerCancel={cancelHold} onPointerLeave={cancelHold}
    onContextMenu={event=>event.preventDefault()}
    onClickCapture={event=>{
     if(confirmDelete.current?.open||picker.current?.open){
      event.preventDefault()
      event.stopPropagation()
     }
    }}>
   <details>
    <summary>
     <mark>{item.category}</mark>
     <h2>{item.title}</h2>
     {item.photo&&<img className="thumb" alt="附图" src={'/api?photo='+item.photo}/>}
     <span>{item.owner}</span>
    </summary>
    <div className="detail">
     <div className="row"><strong>{item.title}</strong><button onClick={()=>me?open(item):pick(()=>open(item))}>编辑</button>
     <button className="no" onClick={()=>askDelete(item)}>删除</button></div>
     <small>待表态 {members.length-yes-no} 人</small>
     {item.note&&<p>{item.note}</p>}
     {item.photo&&<img alt="查看大图" src={'/api?photo='+item.photo} onClick={()=>zoom(item.photo)}/>}
   <div className="grid votes">{members.map(name=><span key={name} className={choice(name)>0?'yes':choice(name)<0?'no':''}>{choice(name)>0?'✓ ':choice(name)<0?'✕ ':'· '}{name}</span>)}</div>
    </div>
   </details>
   <div className="voteBar">
   {me?<QuickExpense item={item} busy={busy} save={(record,data)=>send('expense',record,data)}/>:
    <button onClick={()=>pick()}>{item.cents==null?'¥ 填花费':'¥'+money(item.cents)}</button>}
   {!me&&<span>✓ 同意 {yes}　✕ 不同意 {no}</span>}
   {me&&<div className="actions">{[1,-1].map(value=><button key={value} disabled={busy} aria-pressed={choice(me)===value} className={choice(me)===value?(value===1?'yes':'no'):''} onClick={()=>{
    const data=new FormData()
    data.set('choice',String(choice(me)===value?0:value))
    send('vote',item,data)
   }}>{value===1?'✓ 同意 '+yes:'✕ 不同意 '+no}{choice(me)===value?' · 撤回':''}</button>)}</div>}
   </div>
  </article>
 })}
 <dialog ref={totalsDialog} aria-label="全员花费" onClick={e=>{if(e.target===totalsDialog.current)totalsDialog.current?.close()}}>
  <Totals items={list} me={me} onClose={()=>totalsDialog.current?.close()}/>
 </dialog>
 <footer><button className="jump" onClick={()=>totalsDialog.current?.showModal()} disabled={!!status}>花费汇总</button><button className="primary" onClick={()=>me?open():pick(name=>open(undefined,name))}>＋ 添加准备事项</button></footer>
 <dialog ref={dialog} onClose={()=>edit(null)}>
 {draft&&<form onSubmit={event=>{event.preventDefault();send('save',draft,new FormData(event.currentTarget))}}>
 <div className="row"><strong>{draft.id?'编辑事项':'添加准备事项'}</strong><button type="button" disabled={busy} onClick={()=>dialog.current?.close()}>取消</button></div>
 <label>带什么 / 玩什么<input required name="title" maxLength={60} defaultValue={draft.title} placeholder="比如，你画我猜"/></label>
 <div className="actions">
  <label>分类<select name="category" value={draftCat} onChange={e=>setDraftCat(e.target.value)}>{categories.map(o=><option key={o}>{o}</option>)}</select></label>
  <label>谁负责<select name="owner" defaultValue={draft.owner}>{members.map(o=><option key={o}>{o}</option>)}</select></label>
 </div>
 {draftCat!=='其他'&&<ExpenseFields item={draft}/>}
 <label>{draftCat==='其他'?'详细内容（可直接复制）':'备注'}<textarea name="note" rows={draftCat==='其他'?4:3} maxLength={800} defaultValue={draft.note} placeholder={draftCat==='其他'?'填写地址、集合时间、Wi-Fi、注意事项等…':'数量、玩法、还需要谁帮忙…'}/></label>
 {draft.photo&&<label><input type="checkbox" name="remove"/> 移除原图</label>}
 <label>{draft.photo?'替换图片':'附一张图片'}<input type="file" name="file" accept="image/*"/></label>
 <button className="primary" disabled={busy}>{busy?'正在保存…':'保存'}</button>
 {draft.id&&<button type="button" disabled={busy} onClick={()=>askDelete(draft)}>删除事项</button>}
 </form>}</dialog>
 {preview&&<button className="lightbox" onClick={()=>zoom('')}><img src={'/api?photo='+preview} alt="点击关闭"/></button>}
 </main>
}
