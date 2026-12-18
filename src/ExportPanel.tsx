import { AudioLines, Camera, Check, Download, FastForward, Film, Play, RotateCcw, Rewind, SlidersHorizontal } from "lucide-react"
import { Operation, Progress, Quality, Result, Source, stamp } from "./media"

export const operations = [
  {id:"video",name:"Video clip",icon:Film,formats:["mp4","webm"]},
  {id:"audio",name:"Audio clip",icon:AudioLines,formats:["mp3","wav"]},
  {id:"frame",name:"Screenshot",icon:Camera,formats:["png","jpeg"]},
  {id:"speed",name:"Time-lapse",icon:FastForward,formats:["mp4"]},
  {id:"reverse",name:"Reverse",icon:Rewind,formats:["mp4"]},
] as const

type Props = {
  op:Operation; pick:(op:Operation)=>void; format:string; setFormat:(f:string)=>void
  speed:number; setSpeed:(speed:number)=>void; mute:boolean; setMute:(mute:boolean)=>void
  target:string; setTarget:(s:string)=>void; recent?:Source; frame:string; setFrame:(s:string)=>void
  frameMode:string; setFrameMode:(s:string)=>void; outputDuration:number; frameTime:number
  error:string; exporting:string; start:()=>void; progress:Progress|null; completed:Result|null
  failure:string; retry:()=>void; previewResult:()=>void; qualities:Quality[]; quality:string
  setQuality:(s:string)=>void; loadingQuality:boolean; qualityError:string; reloadQuality:()=>void
}

function ExportProgress({stage,percent,eta}:Progress) {
  const seconds = eta===null ? null : Math.max(1,Math.ceil(eta))
  const estimate = seconds===null ? "" : seconds<60 ? `About ${seconds} second${seconds===1?"":"s"} left` : `About ${Math.ceil(seconds/60)} min left`
  return <div className="progress-box">
    <div className="progress-caption" role="status">{[stage,percent===null?"":percent+"%",estimate].filter(Boolean).join(" · ")}</div>
    <div className={"progress-track"+(percent===null?" pending":"")} role="progressbar" aria-label={stage+" progress"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent??undefined}>
      {percent!==null&&<span style={{width:percent+"%"}}><i/></span>}
    </div>
  </div>
}

export function ExportPanel(p:Props) {
  const current=operations.find(item=>item.id===p.op)!
  const video=["video","speed","reverse"].includes(p.op)
  const duration=p.op==="frame"?p.frameTime:p.outputDuration
  return <aside className="panel export-panel">
    <header className="panel-head"><h2><SlidersHorizontal/>Export settings</h2></header>
    <div className="settings-body">
      <fieldset className="mode-list"><legend>Output type</legend>
        {operations.map(item=><button key={item.id} className={"op"+(item.id===p.op?" active":"")} aria-pressed={item.id===p.op} onClick={()=>p.pick(item.id)}>
          <item.icon/>{item.name}{item.id===p.op&&<Check className="mode-check"/>}
        </button>)}
      </fieldset>
      <div className="output-options">
        {p.op==="reverse"&&<><label htmlFor="target">Apply to</label><select id="target" value={p.target} onChange={e=>p.setTarget(e.target.value)}><option value="range">Timeline selection</option><option value="recent" disabled={!p.recent}>Most recent exported clip</option></select></>}
        <label htmlFor="format">File format</label><select id="format" value={p.format} onChange={e=>p.setFormat(e.target.value)}>{current.formats.map(f=><option key={f} value={f}>{f.toUpperCase()}{f==="mp4"?" · H.264":f==="webm"?" · VP9":""}</option>)}</select>
        {video&&<><label htmlFor="quality">Quality</label><select id="quality" required disabled={p.loadingQuality||!p.qualities.length} value={p.quality} onChange={e=>p.setQuality(e.target.value)}>
          <option value="" disabled>{p.loadingQuality?"Finding resolutions…":"Choose quality"}</option>
          {p.qualities.map(q=><option key={q.value} value={q.value}>{q.original?"Original · ":""}{q.width} × {q.height}</option>)}
        </select>{p.qualityError&&<div className="error" role="alert">{p.qualityError} <button className="text-action" onClick={p.reloadQuality}>Retry loading</button></div>}</>}
        {p.op==="speed"&&<><label>Playback speed</label><div className="seg">{[2,4,8].map(s=><button key={s} aria-pressed={p.speed===s} onClick={()=>p.setSpeed(s)}>{s}×</button>)}</div></>}
        {(p.op==="speed"||p.op==="reverse")&&<label className="check"><input type="checkbox" checked={p.mute} onChange={e=>p.setMute(e.target.checked)}/>Mute {p.op==="speed"?"time-lapse":"reversed"} audio</label>}
        {p.op==="frame"&&<><label htmlFor="capture">Capture at</label><select id="capture" value={p.frameMode} onChange={e=>p.setFrameMode(e.target.value)}><option value="playhead">Current playhead</option><option value="typed">Typed timestamp</option></select>{p.frameMode==="typed"&&<input aria-label="Frame timestamp" value={p.frame} onChange={e=>p.setFrame(e.target.value)}/>}</>}
      </div>
      <div className="export-summary"><span>{p.op==="frame"?"Frame time":"Output duration"}</span><b>{Number.isFinite(duration)?stamp(duration):"—"}</b></div>
      {p.error&&<p className="error" role="alert">{p.error}</p>}
      <button className="export-btn" disabled={!!p.exporting||!!p.error||(video&&!p.quality)} onClick={p.start}>
        <Download/><span>{p.exporting?"Working…":"Export "+current.name.toLowerCase()}</span>
      </button>
      {p.progress&&<ExportProgress {...p.progress}/>}
      {p.failure&&<div className="export-outcome"><p className="error" role="alert">{p.failure}</p><button className="secondary" onClick={p.retry}><RotateCcw/>Retry export</button></div>}
      {p.completed&&<div className="export-outcome"><small role="status"><Check/>File ready</small><div className="result-actions">
        <a className="secondary" download={p.completed.name} href={p.completed.url+"?download=true"}><Download/>Download</a>
        <button className="secondary" onClick={p.previewResult}><Play/>Preview</button>
      </div></div>}
    </div>
  </aside>
}

