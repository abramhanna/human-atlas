import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Activity,ArrowUpRight,BookOpen,ChevronLeft,ChevronRight,Eye,EyeOff,Info,ListOrdered,Pause,Play,X} from 'lucide-react';
import {Sheet,SheetContent,SheetTitle,SheetDescription} from '@/components/ui/sheet';
import AnatomyScene from '../scene';
import type {Atlas,Part,SceneState,SystemId,View} from '../anatomy';
import {MOTION_CHANNELS,motionValues,phaseAt,phaseMiddle,ACTIONS_BASE,INACTIVE_COLOR,LEVELS,levelInfo,parseAction,parseIndex,phaseColors,type ActionData,type ActionIndexEntry,type ActionMuscle} from './data';
import './actions.css';

const MODEL_URL='/models/actions/atlas.json';
const VISIBLE:SystemId[]=['skeletal','muscular','connective'];
const PHASE_MS=2600;
const VIEWS:{id:View;label:string;name:string}[]=[{id:'front',label:'Front',name:'front view'},{id:'side',label:'Side',name:'side view'},{id:'back',label:'Back',name:'back view'},{id:'three-quarter',label:'¾',name:'three-quarter view'}];
const NO_SELECTION:string[]=[];

async function getJson(url:string,signal:AbortSignal){const r=await fetch(url,{signal});if(!r.ok)throw new Error(`Could not load ${url} (${r.status}).`);return r.json();}

export default function ActionsPage(){
 const [atlas,setAtlas]=useState<Atlas|null>(null),[progress,setProgress]=useState(0),[error,setError]=useState('');
 const [index,setIndex]=useState<ActionIndexEntry[]>([]),[actionId,setActionId]=useState<string|null>(null),[action,setAction]=useState<ActionData|null>(null),[actionError,setActionError]=useState('');
 const [phase,setPhase]=useState(0),[playing,setPlaying]=useState(false),[selectedId,setSelectedId]=useState<string|null>(null);
 const [view,setView]=useState<View>('front'),[reset,setReset]=useState(0),[about,setAbout]=useState(false),[listOpen,setListOpen]=useState(false),[activeOnly,setActiveOnly]=useState(false),[motionOn,setMotionOn]=useState(true);
 const detailTitle=useRef<HTMLHeadingElement>(null),aboutTitle=useRef<HTMLHeadingElement>(null),headerRef=useRef<HTMLElement>(null),pickerRef=useRef<HTMLElement>(null),dockRef=useRef<HTMLElement>(null);
 const [insets,setInsets]=useState({top:16,bottom:200});
 // Tell the scene how much of the screen the controls cover, so the whole body stays in view.
 useLayoutEffect(()=>{
  const measure=()=>{const w=innerWidth,h=innerHeight,dock=dockRef.current?.getBoundingClientRect();
   // Top controls that overlap the body's column (centre ± 170 px) push the body down.
   const top=[headerRef,pickerRef].reduce((t,r)=>{const b=r.current?.getBoundingClientRect();return b&&b.right>w/2-170&&b.left<w/2+170?Math.max(t,b.bottom+6):t;},16);
   const bottom=!dock||dock.left>w/2?28:h-dock.top+10;
   setInsets(i=>Math.abs(i.top-top)<2&&Math.abs(i.bottom-bottom)<2?i:{top,bottom});};
  measure();const ro=new ResizeObserver(measure);[headerRef,pickerRef,dockRef].forEach(r=>r.current&&ro.observe(r.current));addEventListener('resize',measure);
  return()=>{ro.disconnect();removeEventListener('resize',measure);};},[]);

 // Model and action index load in parallel; the model is the muscles-and-bones subset only.
 useEffect(()=>{const abort=new AbortController();
  getJson(MODEL_URL,abort.signal).then(d=>setAtlas(d as Atlas)).catch(e=>{if(e.name!=='AbortError')setError(e.message);});
  getJson(ACTIONS_BASE+'index.json',abort.signal).then(d=>{const list=parseIndex(d).actions;setIndex(list);setActionId(id=>id??list.find(a=>a.file)?.id??null);}).catch(e=>{if(e.name!=='AbortError')setActionError(e.message);});
  return()=>abort.abort();},[]);
 const entry=index.find(a=>a.id===actionId);
 useEffect(()=>{if(!entry?.file)return;const abort=new AbortController();setAction(null);setActionError('');setPhase(0);setPlaying(false);
  getJson(ACTIONS_BASE+entry.file,abort.signal).then(d=>{const a=parseAction(d);setAction(a);setActiveOnly(!!a.activeOnly);setMotionOn(true);}).catch(e=>{if(e.name!=='AbortError')setActionError(e.message);});
  return()=>abort.abort();},[entry?.file]);

 const parts=useMemo(()=>new Map(atlas?.parts.map(p=>[p.id,p])),[atlas]);
 const muscleIds=useMemo(()=>atlas?.parts.filter(p=>p.system==='muscular').map(p=>p.id)??[],[atlas]);
 const current=action?.phases[phase];
 const colors=useMemo(()=>phaseColors(current,muscleIds),[current,muscleIds]);
 // "Active only": hide muscles that are not working in this phase, so deep muscles can be seen.
 const hidden=useMemo(()=>{if(!activeOnly)return NO_SELECTION;const on=new Set(current?.muscles.map(m=>m.id));return muscleIds.filter(id=>!on.has(id));},[activeOnly,current,muscleIds]);
 // IDs in the action file that the model does not contain are skipped, and reported once.
 const missing=useMemo(()=>{if(!action||!atlas)return[];const ids=new Set(action.phases.flatMap(p=>p.muscles.map(m=>m.id)));return [...ids].filter(id=>parts.get(id)?.system!=='muscular');},[action,atlas,parts]);
 useEffect(()=>{if(missing.length)console.warn(`Action "${action?.action}": ${missing.length} muscle id(s) not in the model were skipped:`,missing);},[missing,action]);

 const phaseCount=action?.phases.length??0;
 // Motion: one clock drives both the body's movement and which phase (colours) is shown.
 const motion=motionOn?action?.motion:undefined;
 const motionState=useMemo(()=>({values:new Float32Array(MOTION_CHANNELS.length)}),[]);
 const cycle=useRef(0),clockPhase=useRef(-1);
 useEffect(()=>{if(!motion)return;cycle.current=phaseMiddle(motion,Math.min(phase,motion.phaseStarts.length-1));clockPhase.current=phase;motionValues(motion,cycle.current,motionState.values);
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[motion]);
 useEffect(()=>{if(motion&&phase!==clockPhase.current){cycle.current=phaseMiddle(motion,phase);clockPhase.current=phase;motionValues(motion,cycle.current,motionState.values);}},[phase,motion,motionState]);
 useEffect(()=>{if(!motion||!playing)return;let frame=0,last=performance.now();
  const tick=(now:number)=>{cycle.current=(cycle.current+Math.min(now-last,100)/1000/motion.cycleSeconds)%1;last=now;motionValues(motion,cycle.current,motionState.values);
   const ph=phaseAt(motion,cycle.current);if(ph!==clockPhase.current){clockPhase.current=ph;setPhase(ph);}frame=requestAnimationFrame(tick);};
  frame=requestAnimationFrame(tick);return()=>cancelAnimationFrame(frame);},[motion,playing,motionState]);
 const step=useCallback((d:number)=>{if(!phaseCount)return;setPhase(p=>(p+d+phaseCount)%phaseCount);},[phaseCount]);
 useEffect(()=>{if(!playing||!phaseCount||motion)return;const t=setInterval(()=>step(1),PHASE_MS);return()=>clearInterval(t);},[playing,phaseCount,step,motion]);
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.target instanceof HTMLInputElement||e.target instanceof HTMLTextAreaElement||about)return;
   if(e.key==='ArrowRight'){e.preventDefault();setPlaying(false);step(1);}else if(e.key==='ArrowLeft'){e.preventDefault();setPlaying(false);step(-1);}
   else if(e.key===' '&&!(e.target instanceof HTMLButtonElement)){e.preventDefault();setPlaying(p=>!p);}else if(e.key==='Escape'){setSelectedId(null);setListOpen(false);}};
  window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[step,about]);

 const selected=useMemo(()=>selectedId?[selectedId]:NO_SELECTION,[selectedId]);
 const sceneState=useMemo<SceneState>(()=>({explode:0,visible:VISIBLE,selected,isolate:false,view,rotate:false,reset,colors,insets,hidden,motion:motion?motionState:undefined,inspectorOpen:false}),[selected,view,reset,colors,insets,hidden,motion,motionState]);
 const select=useCallback((id:string)=>{setSelectedId(id);setListOpen(false);},[]);
 const selectedPart=selectedId?parts.get(selectedId):undefined;
 const activeHere=(id:string)=>current?.muscles.find(m=>m.id===id);
 const grouped=useMemo(()=>LEVELS.map(l=>({...l,muscles:(current?.muscles??[]).filter(m=>m.level===l.level&&parts.get(m.id)?.system==='muscular')})),[current,parts]);
 const loading=!error&&progress<100;

 return <main className="studio ax">
  {atlas&&<AnatomyScene atlas={atlas} state={sceneState} onSelect={select} onProgress={n=>{setProgress(n);if(n===100)setError('');}} onError={setError}/>}
  <div className="vignette"/>
  <header className="ax-header" ref={headerRef}><div className="eyebrow"><span className="status-dot"/> MUSCLES IN ACTION</div><h1>Human Atlas</h1><p className="ax-sub">Pick an action and step through it to see which muscles work.</p></header>

  <nav className="ax-picker glass" ref={pickerRef} aria-label="Choose an action">{index.map(a=>{const ready=!!a.file;return <button key={a.id} className={`ax-pick ${a.id===actionId?'active':''}`} aria-pressed={a.id===actionId} disabled={!ready} onClick={()=>{setActionId(a.id);setSelectedId(null);}}><span>{a.name}</span>{!ready&&<small>Coming soon</small>}</button>;})}
</nav>
  <button className="ax-icon ax-info glass" aria-label="Sources, credits and notes" title="Sources, credits and notes" onClick={()=>setAbout(true)}><Info size={18}/></button>

  <nav className="ax-views glass" aria-label="Camera view">{VIEWS.map(v=><button key={v.id} className={view===v.id?'active':''} aria-pressed={view===v.id} aria-label={v.name} title={v.name} onClick={()=>{setView(v.id);setReset(r=>r+1);}}>{v.label}</button>)}
   <button className={`ax-only ${activeOnly?'active':''}`} aria-pressed={activeOnly} aria-label="Show only active muscles" title={activeOnly?'Showing only active muscles':'Show only active muscles'} onClick={()=>setActiveOnly(a=>!a)}>{activeOnly?<EyeOff size={16}/>:<Eye size={16}/>}<span className="ax-desktop">Active only</span></button>
   {action?.motion&&<button className={`ax-only ${motionOn?'active':''}`} aria-pressed={motionOn} aria-label="Animate the body" title={motionOn?'Body moves with the phases':'Body stays still'} onClick={()=>setMotionOn(m=>!m)}><Activity size={16}/><span className="ax-desktop">Motion</span></button>}</nav>

  <section className={`ax-panel glass ${listOpen?'open':''}`} aria-label="Active muscles in this phase">
   <div className="ax-panel-head"><div><div className="eyebrow">{action?.action??'ACTION'}</div><h2>{current?.name??'…'}</h2></div><button className="ax-icon ax-mobile" aria-label="Close muscle list" onClick={()=>setListOpen(false)}><X size={18}/></button></div>
   {current?.note&&<p className="ax-note">{current.note}</p>}
   {current&&!current.muscles.length&&current.note?null:<div className="ax-list">{grouped.map(g=><div key={g.level} className="ax-group"><h3><i style={{background:g.color}}/>{g.label}<span>{g.muscles.length}</span></h3>
    {g.muscles.length?g.muscles.map(m=><button key={m.id} className={selectedId===m.id?'active':''} onClick={()=>select(m.id)}><span>{parts.get(m.id)?.name}</span><small>{m.role}</small></button>):<p className="ax-none">None in this phase</p>}</div>)}</div>}
  </section>

  {selectedPart&&<SelectionCard part={selectedPart} here={activeHere(selectedPart.id)} action={action} phase={phase} onClose={()=>setSelectedId(null)} titleRef={detailTitle} onPhase={i=>{setPlaying(false);setPhase(i);}}/>}

  <section ref={dockRef} className={`ax-dock glass ${selectedPart?'has-selection':''}`} aria-label="Phase controls">
   <div className="ax-transport">
    <button className="ax-icon" aria-label="Previous phase" onClick={()=>{setPlaying(false);step(-1);}} disabled={!phaseCount}><ChevronLeft size={20}/></button>
    <button className="ax-play" aria-label={playing?'Pause':'Play through phases'} onClick={()=>setPlaying(p=>!p)} disabled={!phaseCount}>{playing?<Pause size={18}/>:<Play size={18}/>}<span>{playing?'Pause':'Play'}</span></button>
    <button className="ax-icon" aria-label="Next phase" onClick={()=>{setPlaying(false);step(1);}} disabled={!phaseCount}><ChevronRight size={20}/></button>
    <div className="ax-phase-name" aria-live="polite"><small>Phase {phaseCount?phase+1:0} of {phaseCount}{action?.phaseLabel?` · ${action.phaseLabel}`:''}</small><strong>{current?.name??(actionError?'Unavailable':'Loading…')}</strong></div>
    <button className="ax-icon ax-mobile" aria-label="Show active muscles" onClick={()=>setListOpen(true)}><ListOrdered size={19}/></button>
   </div>
   <div className="ax-phases" role="tablist" aria-label="Phases">{action?.phases.map((p,i)=><button key={p.name} role="tab" aria-selected={i===phase} className={i===phase?'active':''} onClick={()=>{setPlaying(false);setPhase(i);}}>{p.name}{i===phase&&playing&&<i key={phase} className="ax-progress" style={{animationDuration:`${PHASE_MS}ms`}}/>}</button>)}</div>
   <ul className="ax-legend" aria-label="Colour legend">{LEVELS.map(l=><li key={l.level}><i style={{background:l.color}}/>{l.level} · {l.label}</li>)}<li><i style={{background:INACTIVE_COLOR}}/>Not active</li></ul>
  </section>

  <footer className="ax-footer"><span>Educational only, not medical advice.</span><span className="ax-credit"><span className="ax-wide">Anatomy: </span><a href="https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html" target="_blank" rel="noreferrer">BodyParts3D</a> © DBCLS, CC BY 4.0 <b>·</b> <button onClick={()=>setAbout(true)}>Sources & credits</button><span className="ax-desktop"> <b>·</b> <a href="#/atlas">Full atlas</a></span></span></footer>

  {loading&&<div className="loading glass ax-loading" role="status"><div><strong>Loading muscles and bones</strong><span>{progress}%</span><div className="loading-track"><i style={{width:`${progress}%`}}/></div></div></div>}
  {(error||actionError)&&<div className="loading glass error ax-loading" role="alert"><p>{error||actionError}</p><button onClick={()=>location.reload()}>Reload</button></div>}

  <Sheet open={about} onOpenChange={setAbout}><SheetContent initialFocus={aboutTitle} className="about-sheet glass ax-about"><div className="eyebrow">SOURCES & CREDITS</div><SheetTitle ref={aboutTitle} tabIndex={-1} className="structure-title">{action?.action??'About'}</SheetTitle>
   <SheetDescription>Educational only, not medical advice. Activity levels are simplified from published research on healthy adults and vary between people.</SheetDescription>
   <div className="about-copy">
    {action&&<><h3>Assumptions</h3><p>{action.assumptions}</p>
     <h3>How to read the colours</h3><p>3 = primary mover, 2 = assists, 1 = stabilizes. Grey muscles are not active, or not significantly active, in this phase.</p>
     {action.unmapped.length>0&&<><h3>Not shown (not in the 3D model)</h3><ul>{action.unmapped.map(u=><li key={u}>{u}</li>)}</ul></>}
     {missing.length>0&&<p className="ax-warn">{missing.length} muscle id(s) in this action file are not in the model and were skipped.</p>}
     <h3>Research sources</h3><ol className="ax-sources">{action.sources.map(s=><li key={s}>{s}</li>)}</ol></>}
    <h3>Anatomy</h3><p>BodyParts3D, © The Database Center for Life Science, licensed under CC Attribution 4.0 International. Geometry simplified and repackaged; some muscles regrouped from other systems.</p>
    <a href="https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html" target="_blank" rel="noreferrer">Dataset license <ArrowUpRight size={14}/></a>
    <a href="https://academic.oup.com/nar/article/37/suppl_1/D782/1000752" target="_blank" rel="noreferrer">BodyParts3D publication <ArrowUpRight size={14}/></a>
    <h3>Software</h3><p>Based on the open-source Human Atlas viewer, released under the MIT License. See the LICENSE file in the source code.</p>
    <a href="#/atlas" onClick={()=>setAbout(false)}>Open the full anatomy atlas <BookOpen size={14}/></a>
   </div></SheetContent></Sheet>
 </main>;
}

function SelectionCard({part,here,action,phase,onClose,onPhase,titleRef}:{part:Part;here:ActionMuscle|undefined;action:ActionData|null;phase:number;onClose:()=>void;onPhase:(i:number)=>void;titleRef:React.RefObject<HTMLHeadingElement|null>}){
 const muscle=part.system==='muscular',level=here?levelInfo(here.level):undefined;
 const across=action?.phases.map(p=>p.muscles.find(m=>m.id===part.id));
 const inAction=!!across?.some(Boolean);
 return <aside className="ax-detail glass" aria-label="Selected structure">
  <button className="ax-icon ax-close" aria-label="Close" onClick={onClose}><X size={18}/></button>
  <div className="eyebrow">{muscle?'MUSCLE':part.system==='connective'?'TENDON':'BONE'}</div>
  <h2 ref={titleRef} tabIndex={-1}>{part.name}</h2>
  {muscle?<>{level?<div className="ax-level"><i style={{background:level.color}}/><strong>Level {level.level} · {level.label}</strong></div>:<div className="ax-level"><i style={{background:INACTIVE_COLOR}}/><strong>Not active in this phase</strong></div>}
   {here&&<p className="ax-role">{here.role}</p>}
   {action&&<div className="ax-across"><small>{inAction?`Across ${action.action.toLowerCase()}`:`Not listed in ${action.action.toLowerCase()}`}</small><div>{action.phases.map((p,i)=>{const m=across?.[i];return <button key={p.name} className={i===phase?'active':''} onClick={()=>onPhase(i)} title={`${p.name}: ${m?`level ${m.level}`:'not active'}`} aria-label={`${p.name}: ${m?`level ${m.level}`:'not active'}`}><i style={{background:m?levelInfo(m.level)!.color:INACTIVE_COLOR}}/><span>{p.name}</span></button>;})}</div></div>}</>
   :<p className="ax-role">{part.system==='connective'?'Shown for context; tendons are not rated.':'Bones are shown for context and are not rated.'}</p>}
 </aside>;
}
