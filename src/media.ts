export type Source = {
  id: string; name: string; duration: number; fps: number; width: number; height: number;
  hasAudio: boolean; url: string; strip: string; demo?: boolean; youtube?: string
}
export type Operation = "video" | "audio" | "frame" | "speed" | "reverse"
export type Quality = {value:string; width:number; height:number; original:boolean}
export type Progress = {stage:string; percent:number|null; eta:number|null}
export type ExportRequest = {source:string; start:number; end:number; operation:Operation; format:string; speed:number; mute:boolean; at:number; quality?:string}
export type Result = { id: string; name: string; operation: Operation; url: string; source?: Source; status: string; error?: string; progress:Progress }

export function stamp(n: number, precision = 3) {
  const scale = 10 ** precision
  const ticks = Math.round(Math.max(0, Number.isFinite(n) ? n : 0) * scale)
  const sec = Math.floor(ticks / scale)
  const pad = (value: number) => String(value).padStart(2, "0")
  const hours = Math.floor(sec / 3600)
  return (hours ? pad(hours) + ":" : "") + pad(Math.floor(sec / 60) % 60) + ":" + pad(sec % 60) +
    (precision ? "." + String(ticks % scale).padStart(precision,"0") : "")
}
export function parseStamp(s: string) {
  if (!/^(?:\d+:)?\d+:[0-5]\d(?:\.\d+)?$/.test(s.trim())) return NaN
  const fields = s.trim().split(":").map(Number)
  if (fields.length === 3 && fields[1] >= 60) return NaN
  return fields.reduce((total, value) => total * 60 + value, 0)
}
export function youtubeId(input: string) {
  try {
    const url = new URL(input.includes("://") ? input : "https://" + input)
    if (!["https:", "http:"].includes(url.protocol) || url.port || url.username || url.password) return null
    const host = url.hostname.replace(/^(www\.|m\.)/,"")
    let id = ""
    if (host === "youtu.be") id = url.pathname.slice(1)
    if (host === "youtube.com") id = url.pathname === "/watch" ? url.searchParams.get("v") || "" :
      url.pathname.match(/^\/(?:shorts|embed)\/([^/]+)\/?$/)?.[1] || ""
    return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null
  } catch { return null }
}
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try { res = await fetch("/api" + path, init) } catch { throw new Error("Cannot reach the processing server. Start FastAPI and retry.") }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(typeof data.detail === "string" ? data.detail : "The server could not process this request. Check that FastAPI is running.")
  return data
}
export async function createExport(request:object, progress:(snapshot:Progress)=>void) {
  const job=await api<{id:string}>("/exports",{
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(request)
  })
  for (;;) {
    const result=await api<Result>("/exports/"+job.id)
    if(result.status==="ready")return result
    if(result.status==="failed")throw new Error(result.error||"Processing failed. Please retry.")
    progress(result.progress)
    await new Promise(resolve=>setTimeout(resolve,350))
  }
}

export interface YTPlayer {
  loadVideoById(options:{videoId:string;startSeconds:number;endSeconds:number}): void;
  getDuration(): number; getCurrentTime(): number; getPlayerState(): number;
  playVideo(): void; pauseVideo(): void; seekTo(t:number,allow:boolean): void;
  mute(): void; unMute(): void; destroy(): void
}
type YTApi = { Player: new (node: HTMLElement, options: object) => YTPlayer }
declare global { interface Window { YT?: YTApi; onYouTubeIframeAPIReady?: () => void } }
let loading: Promise<YTApi> | undefined
export function youtubeAPI() {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  if (!loading) loading = new Promise<YTApi>((resolve,reject) => {
    const script = document.createElement("script")
    const fail = () => { clearTimeout(timer); script.remove(); loading = undefined; reject(new Error("The YouTube player could not load. Check your connection or enter timestamps to export.")) }
    const timer = window.setTimeout(fail,15000)
    window.onYouTubeIframeAPIReady = () => { clearTimeout(timer); resolve(window.YT!) }
    script.onerror = fail
    script.src = "https://www.youtube.com/iframe_api"
    document.head.append(script)
  })
  return loading
}

