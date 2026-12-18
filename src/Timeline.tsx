import { useRef } from "react"
import { Brackets, Clock3, Play, ScanLine, CornerDownLeft } from "lucide-react"
import { Source, parseStamp, stamp } from "./media"

type Props = {source: Source; left: string; right: string; time: number; error: string; setLeft:(s:string)=>void;
  setRight:(s:string)=>void; seek:(t:number)=>void; preview:()=>void; previewing:boolean}

export function Timeline({source,left,right,time,error,setLeft,setRight,seek,preview,previewing}:Props) {
  const rail = useRef<HTMLDivElement>(null)
  const a=parseStamp(left), b=parseStamp(right), d=source.duration
  const pct=(t:number)=> Math.min(100,Math.max(0,(t || 0)/(d || 1)*100))
  const drag = (event:React.PointerEvent, side:"in"|"out"|"play")=>{
    if (!rail.current || !d) return
    event.preventDefault(); event.stopPropagation()
    const rect=rail.current.getBoundingClientRect()
    const node=event.currentTarget as HTMLElement
    node.setPointerCapture(event.pointerId)
    const move=(x:number)=>{
      const v=Math.min(d,Math.max(0,(x-rect.left)/rect.width*d))
      if(side==="in") setLeft(stamp(Math.max(0, Math.min(v,(Number.isFinite(b)?b:d)-0.001))))
      else if(side==="out") setRight(stamp(Math.min(d,Math.max(v,(Number.isFinite(a)?a:0)+0.001))))
      else seek(v)
    }
    move(event.clientX)
    node.onpointermove=e=>move(e.clientX)
    node.onlostpointercapture=()=>{node.onpointermove=null;node.onlostpointercapture=null}
  }
  return <section className="panel timeline"><header className="panel-head"><h2><ScanLine/>Timeline</h2>
    <span className="duration-chip"><Clock3/>{!error ? (b-a).toFixed(3) : "—"}s selected</span></header>
    <div className="timeline-body"><div className="ruler">{Array.from({length:7},(_,i)=><span key={i}>{stamp(d*i/6,0)}</span>)}</div>
    <div ref={rail} className="filmstrip" style={source.strip?{backgroundImage:'url("'+source.strip+'")'}:{}} onPointerDown={e=>drag(e,"play")}>
      <div className="shade" style={{left:0,width:pct(a)+"%"}}/><div className="shade" style={{left:pct(b)+"%",right:0}}/>
      <div className="selected" style={{left:pct(a)+"%",width:Math.max(0,pct(b)-pct(a))+"%"}}/>
      {(["in","out"] as const).map((s,i)=><button key={s} role="slider" aria-label={s==="in"?"In point handle":"Out point handle"} aria-valuemin={0} aria-valuemax={d} aria-valuenow={(i?b:a)||0}
        className={"handle "+s} style={{left:pct(i?b:a)+"%"}} onPointerDown={e=>drag(e,s)}
        onKeyDown={e=>{if(["ArrowLeft","ArrowRight"].includes(e.key)){e.preventDefault(); const delta=(e.key==="ArrowRight"?1:-1)/(source.fps||24);
          if(i)setRight(stamp(Math.min(d,Math.max(a+.001,b+delta))));else setLeft(stamp(Math.max(0,Math.min(b-.001,a+delta))))}}}><i/></button>)}
      <div className="play-line" style={{left:pct(time)+"%"}}/></div>
    <div className="boundaries">{["In point","Out point"].map((label,i)=><div className="boundary" key={label}>
      <label htmlFor={"point"+i}><Brackets/>{label}</label><div className="time-input"><input id={"point"+i} spellCheck={false} value={i?right:left}
        onChange={e=>(i?setRight:setLeft)(e.target.value)}/><button title={"Set "+label.toLowerCase()+" from playhead"} aria-label={"Set "+label.toLowerCase()+" from playhead"} onClick={()=>(i?setRight:setLeft)(stamp(time))}><CornerDownLeft/></button></div></div>)}
      <button className="secondary prev-sel" onClick={preview} disabled={!!error||!d}><Play size={14}/>{previewing?"Stop preview":"Preview selection"}</button></div>
    {error&&<p className="error" role="alert">{error}</p>}</div></section>
}

