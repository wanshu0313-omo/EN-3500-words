import {cloudFetch} from './cloud';
import originalAudio from '../lib/original-audio.json';
import {playOriginal,stopOriginal,unlockOriginalAudio} from './original-player';
import React,{useEffect,useRef,useState} from 'react';
import {BookOpen,LayoutDashboard,Headphones,ChartNoAxesCombined,Settings2,Volume2,Check,RefreshCw,Cloud,ChevronLeft,Search,Play,Pause,RotateCcw,Download,X,Clock3,Leaf} from 'lucide-react';
import {words,tracks} from '../lib/words';
import {derive,dayKey,Review} from '../lib/study';
type Tab='today'|'library'|'listen'|'stats'|'settings';
const nav=[{id:'today',label:'今日学习',icon:LayoutDashboard},{id:'library',label:'我的词书',icon:BookOpen},{id:'listen',label:'听力练习',icon:Headphones},{id:'stats',label:'学习记录',icon:ChartNoAxesCombined}] as const;
export default function StudyApp({userId,email,onLogout}:{userId:string;email:string;onLogout:()=>Promise<void>}){
 const apiFetch=(path:string,init:RequestInit={})=>cloudFetch(path,init,userId);
 const [tab,setTab]=useState<Tab>('today'),[events,setEvents]=useState<Review[]>([]),[target,setTarget]=useState(100),[sync,setSync]=useState('正在连接云端'),[ready,setReady]=useState(false),[pending,setPending]=useState<Review[]>([]),[query,setQuery]=useState(''),[filter,setFilter]=useState('all'),[libraryPage,setLibraryPage]=useState(0);
 const [queue,setQueue]=useState<number[]>([]),[index,setIndex]=useState(0),[mode,setMode]=useState('learn'),[revealed,setRevealed]=useState(false),[session,setSession]=useState(false),[finished,setFinished]=useState(false),[answer,setAnswer]=useState(''),[answerResult,setAnswerResult]=useState<boolean|null>(null),[toast,setToast]=useState('');
 const [track,setTrack]=useState(0),[playing,setPlaying]=useState(false),[rate,setRate]=useState(1),[time,setTime]=useState(0),[duration,setDuration]=useState(0),[elapsed,setElapsed]=useState(0);
 const audio=useRef<HTMLAudioElement>(null),pendingRef=useRef<Review[]>([]),busy=useRef(false),key='ielts-v1-'+userId;
 const progress=derive(events),now=Date.now(),today=dayKey(now);
 const todayEvents=events.filter(e=>dayKey(e.at)===today),learned=Object.keys(progress).length;
 const firstAt:Record<number,number>={};for(const e of events){firstAt[e.wordId]=Math.min(firstAt[e.wordId]??Infinity,e.at)}
 const newToday=Object.values(firstAt).filter(t=>dayKey(t)===today).length;
 const due=words.filter(w=>progress[w.id]&&progress[w.id].due<=now),fresh=words.filter(w=>!progress[w.id]),difficult=words.filter(w=>progress[w.id]?.rating!=='good'&&progress[w.id]);
 const active=words.find(w=>w.id===queue[index]);
 function notify(s:string){setToast(s);setTimeout(()=>setToast(''),4000)}
 function cache(list:Review[],p:Review[]){try{localStorage.setItem(key,JSON.stringify({events:list,pending:p}))}catch{}}
 async function synchronize(){
  if(busy.current)return;busy.current=true;setSync('正在同步');
  try{
   for(const e of [...pendingRef.current]){
    const r=await apiFetch('/api/progress',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({event:e})});if(!r.ok)throw Error('同步失败');
    await r.json();pendingRef.current=pendingRef.current.filter(x=>x.id!==e.id);setPending([...pendingRef.current]);
   }
   const r=await apiFetch('/api/progress',{cache:'no-store'});if(!r.ok)throw Error('连接失败');const data=await r.json() as {events:Review[];target:number};
   setEvents(()=>{const merged=[...new Map([...data.events,...pendingRef.current].map(e=>[e.id,e])).values()];cache(merged,pendingRef.current);return merged});setTarget(data.target);setSync('已同步到云端');setReady(true);
  }catch{setSync('连接中断 · 记录暂存本机');setReady(true)}finally{busy.current=false}
 }
 useEffect(()=>{
  try{const c=JSON.parse(localStorage.getItem(key)||'null');if(c){setEvents(c.events||[]);pendingRef.current=c.pending||[];setPending(pendingRef.current)}}catch{}
  synchronize();const timer=setInterval(synchronize,30000);const focus=()=>synchronize();window.addEventListener('focus',focus);window.addEventListener('online',focus);return()=>{clearInterval(timer);window.removeEventListener('focus',focus);window.removeEventListener('online',focus)};
 },[]);
 useEffect(()=>{if(!session||finished)return;const t=setInterval(()=>{if(document.visibilityState==='visible')setElapsed(x=>x+1)},1000);return()=>clearInterval(t)},[session,finished]);
 useEffect(()=>{if(audio.current)audio.current.playbackRate=rate},[rate,track]);
 function start(kind:string,ids?:number[]){
  const list=ids??(kind==='review'?due.map(w=>w.id):kind==='test'?words.filter(w=>progress[w.id]).map(w=>w.id).sort(()=>Math.random()-.5).slice(0,30):kind==='mistakes'?difficult.map(w=>w.id):[...due.map(w=>w.id),...fresh.slice(0,Math.max(0,target-newToday)).map(w=>w.id)]);
  if(!list.length){notify(kind==='test'?'先学一组单词，再来测试。':'这项任务已完成，稍后再来复习。');return}
  void unlockOriginalAudio().catch(()=>{});
  setQueue(list);setIndex(0);setMode(kind);setRevealed(false);setAnswer('');setAnswerResult(null);setSession(true);setFinished(false);setElapsed(0);
 }
 function record(rating:Review['rating']){
  if(!active)return;stopOriginal();void unlockOriginalAudio().catch(()=>{});const e:Review={id:crypto.randomUUID(),wordId:active.id,rating,at:Date.now()};
  pendingRef.current=[...pendingRef.current,e];setPending([...pendingRef.current]);setEvents(prev=>{const next=[...prev,e];cache(next,pendingRef.current);return next});setSync('等待同步');
  if(index+1>=queue.length)setFinished(true);else setIndex(x=>x+1);setRevealed(false);setAnswer('');setAnswerResult(null);setTimeout(synchronize,0);
 }
 function pronunciationLabel(word:string){return originalAudio.some(a=>a.word===word)?'原书录音':'设备朗读'}
 async function speak(word:string){
  stopOriginal();audio.current?.pause();if('speechSynthesis' in window)window.speechSynthesis.cancel();
  const clip=originalAudio.find(a=>a.word===word);
  if(clip){try{await playOriginal(clip)}catch(err){notify(err instanceof Error?err.message:'原书录音播放失败，请重试。')}return}
  if(!('speechSynthesis' in window)){notify('此词尚无逐词录音，请使用听力练习中的原书分组音频。');return}
  const u=new SpeechSynthesisUtterance(word);u.lang='en-GB';u.rate=.85;window.speechSynthesis.speak(u);
 }
 useEffect(()=>{
  if(!session||finished||!active)return;
  void speak(active.word);
  return ()=>{stopOriginal();if('speechSynthesis' in window)window.speechSynthesis.cancel()};
 },[session,finished,active?.id]);
 useEffect(()=>()=>{stopOriginal();if('speechSynthesis' in window)window.speechSynthesis.cancel()},[]);

 function switchTrack(i:number){setTrack(i);setTime(0);setPlaying(false);if(audio.current){audio.current.pause();audio.current.load()}}
 function download(){const blob=new Blob([JSON.stringify({book:'実践 IELTS 英単語3500 改訂版',exportedAt:new Date().toISOString(),target,events},null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='ielts-study-records.json';a.click();URL.revokeObjectURL(a.href)}
 const visible=words.filter(w=>(w.word.toLowerCase().includes(query.toLowerCase())||(w.meaning.includes(query)||w.meaningJa.includes(query))||String(w.id).padStart(4,'0').includes(query))&&(filter==='all'||filter==='new'&&!progress[w.id]||filter==='hard'&&progress[w.id]&&progress[w.id].rating!=='good'));
 function definitions(w:(typeof words)[number]){return <div className="bilingual"><div><span className="definition-label">原书日文</span><p lang="ja">{w.meaningJa}</p></div><div><span className="definition-label">中文释义</span><p lang="zh-CN">{w.meaning}</p></div></div>}
 useEffect(()=>setLibraryPage(0),[query,filter]);
 function fmt(n:number){return Math.floor(n/60)+':'+String(Math.floor(n%60)).padStart(2,'0')}
 return <div className={session&&!finished?"app-shell study-mode":"app-shell"}>
 <aside className="sidebar"><a className="brand" href="./" aria-label="词序首页"><span className="brand-icon"><BookOpen size={24}/></span><span>词序<small>IELTS VOCABULARY</small></span></a><div className="sidebar-caption">你的学习空间</div><nav>{nav.map(n=><button key={n.id} className={tab===n.id?'nav-item selected':'nav-item'} onClick={()=>{setTab(n.id);setSession(false)}}><n.icon size={19}/>{n.label}{n.id==='today'&&<span className="nav-dot"/>}</button>)}</nav><div className="sidebar-book"><span className="tiny-label">正在学习</span><div className="mini-book">IELTS<span>3500</span></div><b>実践 IELTS 英単語3500</b><small>改订版 · 旺文社</small><div className="thin-bar"><i style={{width:learned/3500*100+'%'}}/></div><small>{learned} / 3500 词已学习</small></div><div className="sidebar-bottom"><button className="nav-item" onClick={()=>{setTab('settings');setSession(false)}}><Settings2 size={18}/>学习设置</button><div className="profile"><span>学</span><div>我的学习账户<small>iPhone 与电脑同步</small></div></div></div></aside>
 <div className="workspace"><header className="topbar"><span className="breadcrumb">我的学习空间 <span>/</span> {session?'单词练习':nav.find(n=>n.id===tab)?.label||'学习设置'}</span><button className={'sync-status '+(pending.length?'waiting':'')} onClick={synchronize} title="点击重新同步"><Cloud size={16}/><span>{sync}{pending.length?` (${pending.length})`:''}</span><RefreshCw size={13}/></button></header>
 <main>
 {!session&&<div className="page-heading"><div><div className="eyebrow">{new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Tokyo',month:'long',day:'numeric',weekday:'long'}).format(new Date())} · 每一天，积累一点</div><h1>{tab==='today'?'让今天的单词，成为明天的底气。':tab==='library'?'从一页书，到真正记住。':tab==='listen'?'让单词的声音，也变得熟悉。':tab==='stats'?'每一次回忆，都算数。':'找到适合你的学习节奏。'}</h1><p>{tab==='today'?'先回忆，再揭晓。按照自己的节奏，完成今天的小目标。':tab==='library'?'保留原书顺序与编号，随时查看、搜索和练习。':tab==='listen'?'使用你提供的原书音频，练习从声音中提取词义。':tab==='stats'?'这里记录你的真实学习进度，手机与电脑共享。':'以第二天还记得多少，决定今天学多少。'}</p></div><div className="edition">实战雅思<span>3500</span>词汇计划</div></div>}
 {!ready&&<p className="notice">正在读取学习记录…</p>}
 {session?(finished?<section className="completion panel"><span className="completion-icon"><Check size={36}/></span><div className="eyebrow">SESSION COMPLETE</div><h1>又向前走了一步。</h1><p>本轮完成 {queue.length} 个词 · 专注 {fmt(elapsed)}</p><p>已安排下一次复习。{pending.length?'记录正在等待同步，请保持此页面打开。':'学习记录已同步。'}</p><button className="primary" onClick={()=>{setSession(false);setTab('today')}}>回到今日学习 </button></section>:active&&<section className="study-area" aria-label="单词练习">
  <div className="study-toolbar"><button className="text-button" onClick={()=>setSession(false)}><ChevronLeft size={18}/>返回</button><span>{mode==='test'?'拼写小测':mode==='review'?'到期复习':'主动回忆'} · {index+1} / {queue.length}</span><span><Clock3 size={15}/>{fmt(elapsed)}</span></div>
  <div className="thin-bar"><i style={{width:index/queue.length*100+'%'}}/></div>
  <article className="flashcard panel">
   <div className="study-word-header"><div className="eyebrow">基本语 1000 · #{String(active.id).padStart(4,'0')}</div>
    {mode!=='test'&&<h2>{active.word}</h2>}
    <button className="sound-button" onClick={()=>speak(active.word)}><Volume2 size={18}/>{mode==='test'?'再听一次':'重播发音'} <small>{pronunciationLabel(active.word)} · 自动播放</small></button>
   </div>
   <div className="study-body" key={active.id}>
    {mode==='test'?<>
     {definitions(active)}
     <form id="spelling-answer" onSubmit={e=>{e.preventDefault();setAnswerResult(answer.trim().toLowerCase()===active.word.toLowerCase());setRevealed(true)}}>
      <input className="answer-input" value={answer} onChange={e=>setAnswer(e.target.value)} placeholder="输入英文拼写" autoComplete="off" autoCapitalize="none" spellCheck={false} aria-label="英文拼写" disabled={revealed}/>
     </form>
     {revealed&&<p className="spelling-result" role="status">{answerResult?'✓ 拼写正确':'再记一次：'+active.word}</p>}
    </>:!revealed?<div className="recall"><p>先想一想：这个词是什么意思？</p></div>:<>
     <div className="meaning"><small>{active.pos}</small>{definitions(active)}</div>
     <details className="study-extras"><summary>原书关联表达{active.phrase?'与练习搭配':''}</summary><div className="word-detail"><span>原书关联表达</span><b>{active.related}</b>{active.phrase&&<><span>补充练习搭配</span><b>{active.phrase}</b></>}</div></details>
    </>}
   </div>
   <div className="study-actions">
    {mode==='test'?revealed?<button className="primary" onClick={()=>record(answerResult?'good':'again')}>记录并继续</button>:<button className="primary" type="submit" form="spelling-answer" disabled={!answer.trim()}>检查答案</button>:revealed?<>
     <p className="muted">刚才回忆得怎么样？</p>
     <div className="rating-buttons"><button onClick={()=>record('again')}>不会<small>10分钟后</small></button><button onClick={()=>record('hard')}>模糊<small>明天再见</small></button><button onClick={()=>record('good')}>认识<small>进入间隔复习</small></button></div>
    </>:<button className="primary" onClick={()=>setRevealed(true)}>揭晓释义</button>}
   </div>
  </article>
 </section>) : <>
 {tab==='today'&&<><div className="dashboard-grid"><section className="hero-card"><div className="hero-copy"><div className="pill"><span/> DAILY PRACTICE</div><h2>听见。记住。<br/>用起来。</h2><p>把一次学习，变成多次记忆。<br/>今天，从原书第一个词开始。</p><button className="cream-button" disabled={!ready} onClick={()=>start('learn')}>开始今日学习 </button><div className="hero-meta"><Clock3 size={14}/>每日计划 150–180 分钟 · 可分时完成</div></div><div className="hero-art" aria-hidden="true"><div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="book-spine"/><div className="book-cover"><small>THE EVERYDAY<br/>VOCABULARY PRACTICE</small><b>IELTS<br/><em>3500</em></b><span>ONE WORD AT A TIME.</span></div><div className="art-label"><Leaf size={14}/> Small steps, lasting words.</div></div></section><section className="daily-card panel"><div className="section-title"><h3>今日目标</h3><span className="tag">冲刺计划</span></div><div className="goal-number">{newToday}<span>/ {target}<small>新词</small></span></div><div className="thin-bar"><i style={{width:Math.min(100,newToday/target*100)+'%'}}/></div><div className="goal-row"><span>到期复习</span><b>{due.length} <small>词</small></b></div><div className="goal-row"><span>今日回忆次数</span><b>{todayEvents.length} <small>次</small></b></div><div className="daily-note"><span className="dot"/>复习优先，记住比赶进度更重要</div></section></div>
 <div className="sample-notice"><BookOpen size={17}/><span><b>基本语1000已就绪</b> · 已导入原书 0001–1000，保留日文释义与中文辅助释义，配套25段原书音频。</span><button onClick={()=>setTab('library')}>查看词库 </button></div>
 <div className="section-heading"><div><h2>今天的学习路径</h2><p>分四个时段完成，让记忆有时间沉淀。</p></div><span className="tiny-label">YOUR DAILY ROUTINE</span></div><div className="routine-grid">{[{n:'01',time:'早上 · 45分钟',title:'唤醒记忆，认识新词',desc:'先复习昨天的词，再开始今天的新词。',action:'开始学习',icon:BookOpen,fn:()=>start('learn')},{n:'02',time:'中午 · 35分钟',title:'继续积累，主动回忆',desc:'遮住释义，尝试自己说出词义。',action:'继续学习',icon:Leaf,fn:()=>start('learn')},{n:'03',time:'下午 · 20分钟',title:'闭上书，听见单词',desc:'听原书音频，在答案出现前回忆词义。',action:'打开音频',icon:Headphones,fn:()=>setTab('listen')},{n:'04',time:'晚上 · 50–70分钟',title:'回顾旧词，检查记忆',desc:'完成到期复习，再做一轮拼写小测。',action:due.length?'复习 '+due.length+' 词':'开始小测',icon:RefreshCw,fn:()=>due.length?start('review'):start('test')}].map(r=><article className="routine-card panel" key={r.n}><div className="routine-top"><span>{r.n}</span><r.icon size={21}/></div><div className="tiny-label">{r.time}</div><h3>{r.title}</h3><p>{r.desc}</p><button disabled={!ready} className="text-button" onClick={r.fn}>{r.action}</button></article>)}</div><section className="bottom-strip"><div><span className="quote-mark">“</span><p>不要急着翻到下一页，<br/><b>先试着从记忆里找回答案。</b></p></div><div className="review-rhythm"><span className="tiny-label">复习节奏</span><div>{['学习','1天','3天','7天','14天','30天'].map((x,i)=><span key={x} className={i===0?'current':''}>{x}</span>)}</div></div></section></>}
 {tab==='library'&&<><div className="library-summary panel"><BookOpen size={28}/><div><h3>実践 IELTS 英単語3500 · 改订版</h3><p>基础词0001–1000 · 原书第18–42页 · 共1000词</p></div><button className="primary" onClick={()=>start('learn')}>开始学习 </button></div><div className="library-tools"><label className="search"><Search size={18}/><input placeholder="搜索英文、日文、中文或编号" value={query} onChange={e=>setQuery(e.target.value)}/></label><div className="segmented">{[['all','全部'],['new','未学'],['hard','待加强']].map(([v,t])=><button key={v} className={filter===v?'active':''} onClick={()=>setFilter(v)}>{t}</button>)}</div></div><div className="word-table panel"><div className="table-head"><span>编号 / 单词</span><span>日文 / 中文释义</span><span>学习状态</span><span/></div>{visible.slice(libraryPage*40,(libraryPage+1)*40).map(w=><div className="table-row" key={w.id}><div><small>{String(w.id).padStart(4,'0')}</small><button onClick={()=>start('single',[w.id])}>{w.word}</button><button className="icon-button" aria-label={'朗读 '+w.word} onClick={()=>speak(w.word)}><Volume2 size={16}/></button></div><span className="library-definition">{definitions(w)}</span><span className={'word-status '+(progress[w.id]?'seen':'')}>{!progress[w.id]?'未学习':progress[w.id].rating==='good'?'已学习':'待加强'}</span><button className="icon-button" aria-label={'练习 '+w.word} onClick={()=>start('single',[w.id])}>练习</button></div>)}{!visible.length&&<p className="empty">没有找到符合条件的单词。</p>}</div><div className="library-pagination"><button className="secondary" disabled={libraryPage===0} onClick={()=>setLibraryPage(p=>p-1)}>上一页</button><span>第 {libraryPage+1} / {Math.max(1,Math.ceil(visible.length/40))} 页 · 共 {visible.length} 词</span><button className="secondary" disabled={(libraryPage+1)*40>=visible.length} onClick={()=>setLibraryPage(p=>p+1)}>下一页</button></div><p className="footnote">原书关联表达用于帮助理解，不一定在所有语境中可互换。</p></>}
 {tab==='listen'&&<div className="listen-grid"><section className="player panel"><div className="eyebrow">ORIGINAL BOOK AUDIO</div><div className="record-disc"><Headphones size={52}/></div><h2>{tracks[track].label}</h2><p>原书录音 · 40词一组</p><audio ref={audio} key={track} src={'./audio/'+tracks[track].id+'.mp3'} preload="metadata" onLoadedMetadata={e=>setDuration(e.currentTarget.duration)} onTimeUpdate={e=>setTime(e.currentTarget.currentTime)} onPlay={()=>{stopOriginal();if('speechSynthesis' in window)window.speechSynthesis.cancel();setPlaying(true)}} onPause={()=>setPlaying(false)} onEnded={()=>setPlaying(false)} onError={()=>notify('音频加载失败，请检查网络后重试。')}/><input className="seek" type="range" min={0} max={duration||1} step={.1} value={time} onChange={e=>{if(audio.current)audio.current.currentTime=Number(e.target.value)}} aria-label="音频进度"/><div className="time-labels"><span>{fmt(time)}</span><span>{fmt(duration)}</span></div><div className="player-controls"><button className="icon-button" onClick={()=>{if(audio.current)audio.current.currentTime=Math.max(0,time-5)}} aria-label="后退5秒"><RotateCcw size={22}/><small>5秒</small></button><button className="play-button" aria-label={playing?'暂停':'播放'} onClick={async()=>{if(!audio.current)return;try{if(playing)audio.current.pause();else await audio.current.play()}catch{notify('无法播放音频，请再次点击播放。')}}}>{playing?<Pause size={28}/>:<Play size={28}/>}</button><select value={rate} onChange={e=>setRate(Number(e.target.value))} aria-label="播放速度">{[.75,1,1.25,1.5].map(x=><option value={x} key={x}>{x}×</option>)}</select></div><p className="footnote">先听声音，再回忆意思；必要时暂停核对原书。</p></section><section><h3 className="list-title">配套音频</h3>{tracks.map((t,i)=><button key={t.id} className={'track-card panel '+(i===track?'active':'')} onClick={()=>switchTrack(i)}><span className="track-icon"><Headphones size={20}/></span><div><b>{t.label}</b><small>原书分组录音 · MP3</small></div>{i===track?<span className="tag">当前</span>:<Play size={17}/>}</button>)}<div className="listening-tips panel"><h3>一次有效的听辨练习</h3><ol><li>先看书听一遍，确认发音。</li><li>不看书听，暂停并说出核心词义。</li><li>只重复没听出的词，随后自测。</li></ol><p>完整音频可按组播放，也可以在单词卡片中只听当前词的原书录音。</p><button className="text-button" onClick={()=>start('test')}>做一轮拼写小测 </button></div></section></div>}
 {tab==='stats'&&<><div className="stats-grid">{[{v:learned,l:'已学习词数',s:'已导入1000词 / 全书3500词'},{v:todayEvents.length,l:'今日回忆次数',s:'包含新词与复习'},{v:due.length,l:'到期复习',s:'优先完成这些词'},{v:difficult.length,l:'待加强词',s:'最近一次选择不会或模糊'}].map(s=><div className="panel stat-card" key={s.l}><span>{s.l}</span><b>{s.v}</b><small>{s.s}</small></div>)}</div><section className="panel history"><div className="section-title"><h3>最近7天 · 回忆练习</h3><button className="text-button" onClick={download}><Download size={16}/>导出记录</button></div><div className="bar-chart">{Array.from({length:7},(_,i)=>{const d=Date.now()-(6-i)*86400000,k=dayKey(d),count=events.filter(e=>dayKey(e.at)===k).length,max=Math.max(1,...Array.from({length:7},(_,j)=>events.filter(e=>dayKey(e.at)===dayKey(Date.now()-j*86400000)).length));return <div key={k}><b>{count}</b><div className="bar-track"><i style={{height:Math.max(count?3:0,count/max*100)+'%'}}/></div><span>{k.slice(5).replace('-','/')}</span></div>})}</div></section><section className="panel weak-card"><div><h3>再给难词一次机会</h3><p>“不会”和“模糊”是调整复习的线索。</p></div><button className="primary" onClick={()=>start('mistakes')}>练习待加强词 </button></section><p className="footnote">记录按日本时间（Asia/Tokyo）划分日期。第二天随机抽测的表现，比当天的自评更能帮助你调整速度。</p></>}
 {tab==='settings'&&<section className="panel settings-panel"><h2>学习计划</h2><div className="setting-row"><div><b>当前账号</b><p>{email}</p><small>退出前请确认右上角显示“已同步到云端”。</small></div><button className="secondary" onClick={()=>{if(pendingRef.current.length){notify('还有未同步的记录，请先联网同步后再退出。');return}onLogout()}}>退出登录</button></div><label className="setting-row"><div><b>每日新增目标</b><p>建议先以100词试行；旧词复习优先。</p></div><select value={target} onChange={async e=>{const value=Number(e.target.value);try{const r=await apiFetch('/api/progress',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'target',target:value})});if(!r.ok)throw Error();setTarget(value);notify('每日目标已同步')}catch{notify('保存失败，请联网后重试')}}}>{[20,40,60,80,100,120,150].map(v=><option key={v} value={v}>{v}词 / 天</option>)}</select></label><div className="setting-row"><div><b>跨设备同步</b><p>在 iPhone 与电脑上使用同一个邮箱学习账号登录此网站。</p><small>{sync}</small></div><button className="secondary" onClick={synchronize}><RefreshCw size={16}/>立即同步</button></div><div className="setting-row"><div><b>学习记录备份</b><p>导出你在本工具中的学习与复习记录。</p></div><button className="secondary" onClick={download}><Download size={16}/>导出</button></div><div className="settings-note"><h3>关于当前词库</h3><p>已导入第18–42页的基本语1000词：原书日文、中文辅助释义、关联表达及25段分组音频。全书其余2500词尚未导入。0001–1000卡片发音均已接入原书录音。完整录音可在听力练习中按组播放。</p><p>认识后按约第1、3、7、14、30天复习；模糊次日复习，不会10分钟后复习。这里只记录自评和拼写结果，暂不自动调整每日目标。</p><p>iPhone：用 Safari 打开后，可通过“分享 → 添加到主屏幕”快捷进入。离线时记录暂存本机；联网并打开网页后重试同步。</p></div></section>}
 </>}
 <footer>词序 <span>·</span> 一词一步，日有所进。<span className="footer-right">基于《実践 IELTS 英単語3500》改订版</span></footer>
 </main></div>{toast&&<div className="toast" role="status"><Check size={17}/>{toast}<button aria-label="关闭提示" onClick={()=>setToast('')}><X size={16}/></button></div>}
 <nav className="mobile-nav">{nav.map(n=><button key={n.id} className={tab===n.id?'active':''} onClick={()=>{setTab(n.id);setSession(false)}}><n.icon size={21}/><span>{n.label}</span></button>)}<button className={tab==='settings'?'active':''} onClick={()=>{setTab('settings');setSession(false)}}><Settings2 size={21}/><span>设置</span></button></nav>
 </div>
}
