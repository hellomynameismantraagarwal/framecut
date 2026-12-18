import { useEffect, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import { ArrowDownToLine, ArrowRight, CheckCircle2, ChevronRight, Film, History, Keyboard, Link2, Maximize, MonitorPlay, Pause, Play, RotateCcw, Scissors, SkipBack, SkipForward, Upload, Volume2, VolumeX, X } from "lucide-react"
import { api, createExport, ExportRequest, Operation, parseStamp, Progress, Quality, Result, Source, stamp, youtubeAPI, youtubeId, YTPlayer } from "./media"
import { Timeline } from "./Timeline"
import { ExportPanel, operations } from "./ExportPanel"
import "./style.css"

const demo:Source={id:"demo",name:"alpine-drive.mp4",duration:24,fps:24,width:1280,height:568,hasAudio:true,url:"/demo/alpine-drive.mp4",strip:"/demo/filmstrip.jpg",demo:true}
type Modal="history"|"result"|"preview"|"keys"|null
function App(){
  const [source,setSource]=useState<Source>(demo),[left,setLeft]=useState("00:03.000"),[right,setRight]=useState("00:10.000")
  const [time,setTime]=useState(3),[playing,setPlaying]=useState(false),[muted,setMuted]=useState(false),[previewing,setPreviewing]=useState(false)
  const [op,setOp]=useState<Operation>("video"),[format,setFormat]=useState("mp4"),[speed,setSpeed]=useState(4)
  const [reverseMuted,setReverseMuted]=useState(false),[speedMuted,setSpeedMuted]=useState(true)
  const mute=op==="speed"?speedMuted:reverseMuted, setMute=op==="speed"?setSpeedMuted:setReverseMuted
  const [target,setTarget]=useState("range"),[frame,setFrame]=useState("00:03.000"),[frameMode,setFrameMode]=useState("playhead")
  const [modal,setModal]=useState<Modal>(null),[link,setLink]=useState(""),[linkError,setLinkError]=useState(""),[note,setNote]=useState("")
  const [busy,setBusy]=useState(""),[exporting,setExporting]=useState(""),[engine,setEngine]=useState("Checking engine")
  const [buffering,setBuffering]=useState(false)
  const [playerFailed,setPlayerFailed]=useState(false)
  const [results,setResults]=useState<Result[]>([]),[result,setResult]=useState<Result|null>(null)
  const [progress,setProgress]=useState<Progress|null>(null),[completed,setCompleted]=useState<Result|null>(null)
  const [failure,setFailure]=useState(""),[failedRequest,setFailedRequest]=useState<ExportRequest|null>(null)
  const [quality,setQuality]=useState(""),[qualityReload,reloadQuality]=useState(0)
  const [qualityInfo,setQualityInfo]=useState({key:"",options:[] as Quality[],error:""})
  const video=useRef<HTMLVideoElement>(null),yt=useRef<YTPlayer|null>(null),ytHost=useRef<HTMLDivElement>(null),stage=useRef<HTMLDivElement>(null)
  const file=useRef<HTMLInputElement>(null),dialog=useRef<HTMLDialogElement>(null),stopAt=useRef<number|null>(null),pendingSeek=useRef(3)
  const urlInput=useRef<HTMLInputElement>(null)
  const a=parseStamp(left),b=parseStamp(right),d=source.duration,recent=results.find(r=>r.source)?.source
  const useRecent=op==="reverse"&&target==="recent"&&!!recent
  const inputSource=useRecent?recent!.id:source.youtube?source.url:source.id
  const videoOutput=op==="video"||op==="speed"||op==="reverse"
  const qualityKey=videoOutput?inputSource:""
  const loadingQuality=!!qualityKey&&qualityInfo.key!==qualityKey
  useEffect(()=>{
    let active=true
    setQuality("")
    setQualityInfo({key:"",options:[],error:""})
    if(qualityKey){
      api<{qualities:Quality[];duration:number;width:number;height:number}>("/qualities?source="+encodeURIComponent(qualityKey))
        .then(data=>{
          if(!active)return
          setQualityInfo({key:qualityKey,options:data.qualities,error:""})
          setSource(s=>s.youtube&&s.url===qualityKey?{...s,width:data.width,height:data.height,duration:s.duration||data.duration}:s)
        })
        .catch(e=>{if(active)setQualityInfo({key:qualityKey,options:[],error:e.message})})
    }
    return ()=>{active=false}
  },[qualityKey,qualityReload])
  const at=frameMode==="typed"?parseStamp(frame):time
  const rangeError=!Number.isFinite(a+b)?"Use MM:SS or HH:MM:SS, optionally followed by fractional seconds.":
    a>=b?"In point must be earlier than Out point.":d>0&&b>d+0.000001?"Out point exceeds the source duration of "+stamp(d)+". Adjust the selection.":""
  const error=engine==="Engine offline"?"Start the processing server and reload the page.":
    !useRecent&&op==="frame"?(!Number.isFinite(at)||at<0||(d>0&&at>=d)?"Enter a frame time inside the source duration.":""):
    !useRecent&&rangeError?rangeError:op==="audio"&&!source.hasAudio?"This source has no audio track.":""
  const outputDuration=(useRecent?recent!.duration:b-a)/(op==="speed"?speed:1)
  const pause=()=>{video.current?.pause();yt.current?.pauseVideo?.();setPlaying(false);stopAt.current=null;setPreviewing(false)}
  const seek=(n:number)=>{const t=Math.min(d,Math.max(0,n));if(video.current)video.current.currentTime=t;yt.current?.seekTo?.(t,true);setTime(t)}
  const play=()=>{if(video.current)video.current.play().catch(()=>setNote("Playback failed. Try uploading an H.264 MP4."));else yt.current?.playVideo?.()}
  const preview=()=>{
    if(previewing){pause();return}
    if(rangeError)return
    stopAt.current=b
    setPreviewing(true)
    if(source.youtube&&yt.current){
      yt.current.loadVideoById({videoId:source.youtube,startSeconds:a,endSeconds:b})
    }else{
      seek(a);play()
    }
  }
  const clock=(t:number)=>{if(stopAt.current!==null&&t>=stopAt.current){const end=stopAt.current;pause();seek(end)}else setTime(t)}
  const clockRef=useRef(clock);clockRef.current=clock
  const pick=(o:Operation)=>{setOp(o);setFormat(operations.find(x=>x.id===o)!.formats[0])}
  useEffect(()=>{api("/health").then(()=>setEngine("Engine online")).catch(e=>{setEngine("Engine offline");setNote(e.message)})},[])
  useEffect(()=>{if(modal&&!dialog.current?.open)dialog.current?.showModal();if(!modal)dialog.current?.close()},[modal])
  useEffect(()=>{if(!playing||source.youtube)return
    let id=0;const tick=()=>{if(video.current)clockRef.current(video.current.currentTime);id=requestAnimationFrame(tick)};tick();return ()=>cancelAnimationFrame(id)
  },[playing,source.id])
  useEffect(()=>{
    if(!source.youtube||!ytHost.current)return
    let gone=false,player:YTPlayer|undefined,interval=0,bufferTimer=0
    const mount=document.createElement("div");ytHost.current.replaceChildren(mount)
    youtubeAPI().then(YT=>{if(gone)return
      player=new YT.Player(mount,{videoId:source.youtube,playerVars:{playsinline:1,origin:location.origin},events:{
        onReady:()=>{if(gone||!player)return;yt.current=player
          interval=window.setInterval(()=>{
            if(!player)return
            const dur=player.getDuration(),state=player.getPlayerState()
            if(dur>0)setSource(s=>s.duration===dur?s:{...s,duration:dur})
            const position=player.getCurrentTime()||0
            if(state===0&&stopAt.current!==null)clockRef.current(stopAt.current)
            else if(state===1)clockRef.current(position)
            else setTime(position)
            setPlaying(state===1)
          },100)
        },onStateChange:(event:{data:number})=>{
          if(gone)return
          clearTimeout(bufferTimer)
          if(event.data===3)bufferTimer=window.setTimeout(()=>setBuffering(true),3000)
          else setBuffering(false)
        },onAutoplayBlocked:()=>{if(!gone)setNote("Click Play inside the YouTube player to start playback.")},
        onError:(event:{data:number})=>{if(!gone){stopAt.current=null;setPreviewing(false);setPlayerFailed(true);setNote("YouTube playback failed (player error "+event.data+").")}}
      }})
    }).catch(e=>{if(!gone){setPlayerFailed(true);setNote(e.message)}})
    return ()=>{gone=true;clearInterval(interval);clearTimeout(bufferTimer);setBuffering(false);yt.current=null;player?.destroy()}
  },[source.id,source.youtube])
  useEffect(()=>{const handle=(e:KeyboardEvent)=>{if(modal||busy||e.altKey||e.ctrlKey||e.metaKey||/input|textarea|select|button/i.test((e.target as HTMLElement)?.tagName))return
    if(e.key===" "){e.preventDefault();playing?pause():play()}
    if(e.key.toLowerCase()==="i")setLeft(stamp(time))
    if(e.key.toLowerCase()==="o")setRight(stamp(time))
    if(e.key==="ArrowLeft"||e.key==="ArrowRight"){e.preventDefault();seek(time+(e.key==="ArrowLeft"?-1:1)/(source.fps||24))}
  };window.addEventListener("keydown",handle);return()=>window.removeEventListener("keydown",handle)})
  function changeSource(s:Source,keep=false){
    pause();setNote("");pendingSeek.current=keep?Math.min(d?time:0,s.duration):s.demo?3:0
    setCompleted(null);setFailure("");setFailedRequest(null)
    setSource(s);setTime(pendingSeek.current);setMuted(false);setTarget("range");setPlayerFailed(false)
    if(!keep){setLeft(stamp(s.demo?3:0));setRight(stamp(s.demo?10:s.duration?Math.min(7,s.duration):7));setFrame(stamp(0))}
  }
  async function upload(f?:File){
    if(!f)return
    setModal(null);setBusy("Preparing video…");setNote("")
    try{const form=new FormData();form.append("file",f);const s=await api<Source>("/sources",{method:"POST",body:form});const keep=!!source.youtube;changeSource(s,keep)
      if(keep)setNote("Local copy loaded. Your In and Out points were preserved.")
    }catch(e){setNote((e as Error).message)}finally{setBusy("");if(file.current)file.current.value=""}
  }
  function loadLink(e:React.FormEvent){
    e.preventDefault()
    if(exporting||busy)return
    const id=youtubeId(link.trim())
    if(!id){setLinkError("Enter a valid YouTube watch, Shorts, or youtu.be link.");return}
    setLinkError("")
    changeSource({...demo,id:"youtube-"+id,name:"YouTube · "+id,demo:false,youtube:id,url:"https://www.youtube.com/watch?v="+id,strip:"",duration:0,width:0,height:0,fps:0})
    pick("video");setModal(null);setLink("")
  }
  async function submitExport(request:ExportRequest){
    if(exporting||busy)return
    setExporting("Exporting…");setNote("");setCompleted(null);setFailure("")
    setProgress({stage:"Submitting",percent:null,eta:null})
    try{
      const jobState=await createExport(request,setProgress)
      setResults(list=>[jobState,...list]);setCompleted(jobState);setFailedRequest(null)
      if(request.source.startsWith("https://")){
        const download=document.createElement("a")
        download.href=jobState.url+"?download=true";download.download=jobState.name
        document.body.append(download);download.click();download.remove()
      }
    }catch(e){setFailure((e as Error).message);setFailedRequest(request)}
    finally{setExporting("");setProgress(null)}
  }
  function startExport(){
    if(error||(videoOutput&&(!quality||loadingQuality)))return
    submitExport({source:inputSource,operation:op,format,speed,mute,
      start:useRecent||op==="frame"?0:a,
      end:useRecent?recent!.duration:op==="frame"?0:b,
      at:op==="frame"?at:0,quality:videoOutput?quality:undefined})
  }
  async function previewImportedRange(){
    if(!source.youtube||rangeError||exporting||busy)return
    pause();setBusy("Preparing preview…")
    try{
      const clip=await createExport({source:source.url,start:a,end:b},p=>setBusy(p.stage+"…"))
      setResult(clip);setModal("preview")
    }catch(e){setNote((e as Error).message)}finally{setBusy("")}
  }
  function toggleMute(){if(muted)yt.current?.unMute?.();else yt.current?.mute?.();setMuted(!muted)}
  const iconButton=(label:string,func:()=>void,icon:React.ReactNode)=><button className="icon-btn" title={label} aria-label={label} onClick={func}>{icon}</button>
  return <><nav className="topbar"><div className="nav-inner"><a className="brand" href="./"><img src="/mark.svg" alt=""/>Framecut</a><div className="nav-tabs"><button className="nav-active" onClick={()=>setModal(null)}><Scissors/>Editor</button><button onClick={()=>setModal("history")}><History/>Exports{results.length>0&&<b>{results.length}</b>}</button></div><span className="engine"><i className={engine==="Engine online"?"green":""}/>{engine}</span><button className="help-btn" title="Keyboard shortcuts" aria-label="Keyboard shortcuts" onClick={()=>setModal("keys")}><Keyboard/></button></div></nav>
  <main><div className="workspace-heading"><h1>Clip editor</h1><div className="source-actions">
    <form className="source-link" onSubmit={loadLink}><Link2/><input ref={urlInput} aria-label="YouTube URL" aria-invalid={!!linkError} aria-describedby={linkError?"url-error":undefined} placeholder="Paste a YouTube link" value={link} onChange={e=>{setLink(e.target.value);setLinkError("")}}/><button aria-label="Load video" title="Load video" disabled={!link.trim()||!!busy||!!exporting}><ArrowRight/></button></form>
    {!source.youtube&&<button className="secondary" disabled={!!busy||!!exporting} onClick={()=>file.current?.click()}><Upload/>Upload video</button>}
    </div></div>{linkError&&<p id="url-error" className="error" role="alert">{linkError}</p>}
  <input ref={file} type="file" accept="video/*,.mkv,.mov,.avi,.m4v" hidden onChange={e=>upload(e.target.files?.[0])}/>
  {(note||busy||buffering||playerFailed||(source.youtube&&!d))&&<div className="notice" role="status">
    <span>{busy||note||(buffering?"YouTube is buffering.":playerFailed?"The embedded preview is unavailable.":"Loading the YouTube player. You can enter timestamps now.")}</span>
    {source.youtube&&(buffering||playerFailed)&&<button disabled={!!rangeError||!!busy||!!exporting} onClick={previewImportedRange}>Preview imported range</button>}
    {source.youtube&&note&&<button onClick={()=>{setLinkError("");urlInput.current?.focus()}}>Try another URL</button>}
    {note&&<button aria-label="Dismiss message" onClick={()=>setNote("")}><X size={14}/></button>}
  </div>}
  <div className="workspace"><div className="left-column"><section className="panel monitor"><header className="panel-head"><h2><MonitorPlay/>Source preview</h2><span className="source-tag"><i/>{source.demo?"Demo source":source.youtube?"YouTube":"Local source"}</span></header>
    <div className="player-stage" ref={stage}>{source.youtube?<div className="yt-box" ref={ytHost}/>:<video ref={video} key={source.id} src={source.url} poster={source.demo?"/demo/alpine-drive.jpg":undefined} playsInline preload="auto" muted={muted}
      onLoadedMetadata={e=>{e.currentTarget.currentTime=pendingSeek.current}} onTimeUpdate={e=>clockRef.current(e.currentTarget.currentTime)}
      onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)} onEnded={()=>{setPlaying(false);setPreviewing(false);stopAt.current=null}} onClick={()=>playing?pause():play()} onError={()=>setNote("Browser playback failed. Try an H.264 MP4 or reload the source.")}/>}</div>
    <div className="transport">{iconButton(playing?"Pause":"Play",()=>playing?pause():play(),playing?<Pause fill="currentColor"/>:<Play fill="currentColor"/>)}<span className="transport-time"><b>{stamp(time,2)}</b><em>/</em>{d?stamp(d,2):"—"}</span><div className="transport-right">{iconButton("Go to In point",()=>{if(!rangeError)seek(a)},<SkipBack/>)}{iconButton("Go to Out point",()=>{if(!rangeError)seek(b)},<SkipForward/>)}<span className="divider"/>{iconButton(muted?"Unmute":"Mute",toggleMute,muted?<VolumeX/>:<Volume2/>)}{iconButton("Fullscreen",()=>stage.current?.requestFullscreen().catch(()=>setNote("Fullscreen is unavailable in this browser.")),<Maximize/>)}</div></div>
    <div className="file-row"><span className="file-symbol"><Film/></span><strong>{source.name}</strong><span className="file-spec">{source.width?source.width+" × "+source.height+(source.fps?" · "+Math.round(source.fps)+" fps":""):"YouTube preview"}</span>{!source.demo&&iconButton("Load offline demo",()=>changeSource(demo),<RotateCcw/>)}</div></section>
    <Timeline source={source} left={left} right={right} setLeft={v=>{stopAt.current=null;setPreviewing(false);setLeft(v)}} setRight={v=>{stopAt.current=null;setPreviewing(false);setRight(v)}} time={time} seek={seek} preview={preview} previewing={previewing} error={rangeError}/>
    </div><ExportPanel {...{op,pick,format,setFormat,speed,setSpeed,mute,setMute,target,setTarget,recent,frame,setFrame,frameMode,setFrameMode,outputDuration,error,exporting:exporting||busy,frameTime:at,start:startExport,
      progress,completed,failure,retry:()=>{if(failedRequest)submitExport(failedRequest)},previewResult:()=>{setResult(completed);setModal("result")},
      qualities:loadingQuality?[]:qualityInfo.options,quality,setQuality,loadingQuality,qualityError:qualityInfo.error,reloadQuality:()=>reloadQuality(n=>n+1)}}/></div>
  </main>
  <dialog ref={dialog} onCancel={()=>setModal(null)} onClose={()=>setModal(null)} onClick={e=>{if(e.target===dialog.current)setModal(null)}} aria-labelledby="modal-title"><div className="modal-head"><h2 id="modal-title">{modal==="keys"?"Keyboard shortcuts":modal==="history"?"Session exports":modal==="preview"?"Selection preview":"Export ready"}</h2><button className="icon-btn" aria-label="Close dialog" onClick={()=>setModal(null)}><X/></button></div>
  {modal==="preview"&&result&&<div className="result"><video src={result.url} controls playsInline autoPlay/></div>}
  {modal==="keys"&&<div className="shortcuts">{[["Space","Play or pause"],["I","Set In from the playhead"],["O","Set Out from the playhead"],["← / →","Step one frame in local video"],["← / →","Nudge a focused timeline handle"]].map(([k,v])=><p key={v}><kbd>{k}</kbd>{v}</p>)}</div>}
  {modal==="history"&&<div>{results.length?results.map(r=><button className="history-item" key={r.id} onClick={()=>{setResult(r);setModal("result")}}><Film/>{r.name}<ChevronRight/></button>):<p>Your completed exports will appear here.</p>}</div>}
  {modal==="result"&&result&&<div className="result"><div className="success"><CheckCircle2/>{result.name}</div>{result.operation==="frame"?<img src={result.url} alt="Exported frame"/>:result.operation==="audio"?<audio src={result.url} controls/>:<video src={result.url} controls playsInline/>}
    <a className="export-btn" href={result.url+"?download=true"} download={result.name}><ArrowDownToLine/>Download file</a>
    {result.source&&result.source.id===recent?.id&&<button className="secondary" onClick={()=>{pick("reverse");setTarget("recent");setModal(null)}}><RotateCcw/>Reverse this clip</button>}</div>}
  </dialog></>
}
createRoot(document.getElementById("root")!).render(<App/>)

