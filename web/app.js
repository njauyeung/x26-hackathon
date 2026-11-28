"use strict";
/* Marker: three sections (Podcasts, Notes, Record) sharing one set of voice tools on window.Marker. */
const $ = id => document.getElementById(id);
const SAMPLE_LINES = [
 [0,"Welcome back to Second Draft, where we talk about how small teams actually ship."],
 [14,"Today's question is why new hires take so long to feel useful."],
 [29,"My guest ran onboarding for a twelve person product team."],
 [43,"Let me start with the mistake. We handed people a forty page document on day one."],
 [58,"Nobody remembered it, and then we were surprised when they asked the same things again."],
 [74,"So we asked each new person to keep a list of every moment they got stuck."],
 [90,"That list turned out to be far more honest than any survey we had run."],
 [105,"The same five blockers showed up for almost everyone."],
 [121,"We fixed those five before the next person joined."],
 [136,"The second change was giving a real task in the first week."],
 [152,"It had to be small enough to finish, and visible enough that someone would notice."],
 [168,"Finishing something early mattered more than reading everything."],
 [184,"Here's the part people skip: the new hire should write the guide for the next one."],
 [201,"They still remember what was confusing. After three months, that memory is gone."],
 [217,"We gave them one page and thirty minutes. That was the whole process."],
 [233,"What would you do differently now?"],
 [244,"I'd review the stuck list every Friday instead of waiting for the end of the month."],
 [262,"A week is short enough that you can still help the person who raised it."],
 [279,"If you only try one thing, start the list. It costs nothing."],
 [294,"That's it for this episode. Thanks for listening."]
].map(([start,text],i,a) => ({start, end: a[i+1] ? a[i+1][0] : 310, text}));
const SAMPLE = {id:"sample", kind:"sample", title:"The first week problem", show:"Second Draft (made-up sample show)", duration:310, lines:SAMPLE_LINES, sample:true, link:""};
const EXAMPLES = [{id:1,start:74,end:121,note:"Try a stuck list with our next new teammate.",next:"Draft a one line template",example:true}];
const KIND = {sample:"Sample", file:"Your file", spotify:"Spotify", apple:"Apple Podcasts", recording:"Your recording"};

let ep = SAMPLE, moments = [], pos = 190, playing = false, hasAudio = false, clipEnd = null, heardAt = null, lastTouched = null, nextId = 2, timer = null, undo = null;
let known = false, controller = null, openToken = 0, spotifyApi = null, epOpened = false;
let view = "podcasts", podSub = "browse", backTo = "browse", currentShow = null, showToken = 0;
let rec = {active:false}, recordings = [], openRecId = null, recTimer = null, recUrl = null, recClipEnd = null;
const audio = $("audio");
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

const fmt = s => { s=Math.max(0,Math.floor(s)); const h=Math.floor(s/3600), m=Math.floor(s%3600/60), ss=String(s%60).padStart(2,"0"); return h ? h+":"+String(m).padStart(2,"0")+":"+ss : m+":"+ss; };
const clamp = (v,a,b) => Math.min(b,Math.max(a,v));
const el = (tag, props={}, ...kids) => { const n=Object.assign(document.createElement(tag),props); n.append(...kids); return n; };
const num = (v,d,lo,hi) => { const n=Number(v); return clamp(Number.isFinite(n)?Math.round(n):d,lo,hi); };
const str = (v,max=2000) => typeof v==="string" ? v.trim().slice(0,max) : "";
const safeUrl = u => typeof u==="string" && /^https:\/\//.test(u) ? u : "";
const readJSON = (k,d) => { try{ const v=JSON.parse(localStorage.getItem(k)); return v ?? d; }catch(e){ return d; } };
const writeJSON = (k,v) => { try{ localStorage.setItem(k, JSON.stringify(v)); }catch(e){} };
const plural = (n,w) => `${n} ${w}${n===1?"":"s"}`;

/* For Spotify, the position is unknown until the player reports it. */
const current = () => ep.spotify && !known ? null : pos;
const limit = () => ep.spotify || !ep.duration ? Infinity : ep.duration;
const UNSEEN = "MRKR can't see where you are in this episode. Press play in the Spotify player, or type the time on the page.";
const NO_EPISODE = "Open an episode first, or start a recording.";
const linesIn = (a,b) => ep.lines.filter(l => l.end > a && l.start < b);
const excerpt = m => linesIn(m.start,m.end).map(l=>l.text).join(" ");
const epName = () => ep.spotify ? ep.label || "Your Spotify episode" : ep.title;

function artEl(url, name, cls){
  const u = safeUrl(url);
  if(u) return el("img",{src:u, alt:"", loading:"lazy", className:"art "+cls});
  return el("span",{className:"art art-ph "+cls, textContent:(name||"?").trim().charAt(0).toUpperCase(), ariaHidden:"true"});
}

/* Storage. Episode notes in localStorage, recordings in IndexedDB. */
function indexEpisode(){
  const idx = readJSON("marker:index",{});
  idx[ep.id] = {title:epName(), show:ep.show||"", art:ep.art||"", link:ep.link||"", kind:ep.kind, audioUrl:ep.audioUrl||"", duration:ep.duration||0, spotify:ep.spotify||"",
    feedUrl:ep.feedUrl||"", guid:ep.guid||"", description:(ep.description||"").slice(0,1500), date:ep.date||"", genre:ep.genre||"", updated:Date.now()};
  writeJSON("marker:index", idx);
}
function store(){ if(!epOpened) return; writeJSON("marker:"+ep.id, {moments,nextId,link:ep.link,label:ep.label}); indexEpisode(); }
function restore(fallback){
  moments = fallback.map(m=>({...m})); nextId = 2;
  const d = readJSON("marker:"+ep.id, null);
  if(d){ moments=d.moments||[]; nextId=d.nextId||moments.length+2; ep.link=d.link||ep.link||""; if(ep.spotify) ep.label=d.label||""; }
  lastTouched = moments.length ? moments[moments.length-1].id : null; undo=null;
}
const DB = (()=>{
  let p = null;
  const open = () => p ??= new Promise((res,rej)=>{ const r=indexedDB.open("marker",1); r.onupgradeneeded=()=>r.result.createObjectStore("recordings",{keyPath:"id"}); r.onsuccess=()=>res(r.result); r.onerror=()=>rej(r.error); });
  const run = (mode, fn) => open().then(db => new Promise((res,rej)=>{ const t=db.transaction("recordings",mode); const q=fn(t.objectStore("recordings")); t.oncomplete=()=>res(q.result); t.onerror=()=>rej(t.error); }));
  return { all:()=>run("readonly",s=>s.getAll()), put:r=>run("readwrite",s=>s.put(r)), del:id=>run("readwrite",s=>s.delete(id)) };
})();
function saveRec(r){ return DB.put(r).catch(()=>{ $("recStatus").textContent="This browser couldn't store the recording. Download it before you leave the page."; }); }
const saveSoon = (()=>{ let t; return r=>{ clearTimeout(t); t=setTimeout(()=>saveRec(r),400); }; })();

/* Player. The sample has no audio, so a clock stands in for it. */
function setPos(s){ if(ep.spotify) return; pos = clamp(s,0,limit()); if(hasAudio) audio.currentTime = pos; tickUI(); }
function setPlaying(on){
  playing = on; $("play").textContent = on ? "Pause" : "Play";
  clearInterval(timer);
  if(ep.spotify){ playing = false; return; }
  if(hasAudio){ if(on) audio.play().catch(()=>{ setPlaying(false); say("The browser blocked playback. Press Play again."); }); else audio.pause(); }
  else if(on){ let last = performance.now(); timer = setInterval(()=>{ const t = performance.now(); pos += (t-last)/1000; last = t; checkEnd(); tickUI(); },250); }
}
function checkEnd(){
  if(clipEnd!==null && pos>=clipEnd){ clipEnd=null; setPlaying(false); }
  if(ep.duration && pos>=ep.duration){ pos=ep.duration; setPlaying(false); }
}
audio.addEventListener("timeupdate",()=>{ if(hasAudio){ pos=audio.currentTime; checkEnd(); tickUI(); }});
audio.addEventListener("ended",()=>setPlaying(false));
function setDuration(d){
  ep.duration=d; $("dur").textContent=fmt(d); $("seek").max=Math.floor(d);
  document.querySelector(".timeline").hidden=document.querySelector(".times").hidden=!d; renderMarks();
}

let nowIdx = -2;
function tickUI(){
  $("pos").textContent = fmt(pos); $("seek").value = Math.floor(pos);
  const i = ep.lines.findIndex(l => pos>=l.start && pos<l.end);
  if(i!==nowIdx){
    const rows = $("transcript").querySelectorAll(".line");
    rows[nowIdx]?.classList.remove("now"); rows[i]?.classList.add("now"); nowIdx=i;
    if(rows[i]){ const box=$("transcript"); box.scrollTop = rows[i].offsetTop - box.clientHeight/2; }
  }
  if(view==="notes") renderQuickTarget();
}

function pauseEpisode(){ if(ep.spotify){ try{ controller?.pause(); }catch(e){} } else setPlaying(false); }
function resumeEpisode(){ if(ep.spotify){ if(!controller) return false; controller.resume(); return true; } setPlaying(true); return true; }

/* Voice tools. The MCP server and the local API call these through the bridge. */
const Marker = {
  save_moment({seconds=30, at, note="", pause=true}={}){
    seconds=num(seconds,30,5,300); note=str(note);
    if(rec.active) return clipRecording({seconds, note, at});
    if(!epOpened) return {message:NO_EPISODE};
    if(at===undefined) at=current();
    if(at===null) return {message:UNSEEN};
    const end = clamp(Math.round(at),0,limit()), start = Math.max(0,end-seconds);
    if(end-start<1) return {message:"Nothing to save yet. Play a little of the episode first."};
    const m = {id:nextId++, start, end, note, next:""}; moments.push(m); lastTouched=m.id; changed();
    if(pause) pauseEpisode();
    return {message:`Saved ${fmt(start)} to ${fmt(end)}.` + (pause?" Paused.":"") + (note?" Your note is attached.":" Say “note” and your comment."), moment:m};
  },
  rewind({seconds=30}={}){
    if(rec.active) return {message:"MRKR can't rewind a live recording."};
    if(!epOpened) return {message:NO_EPISODE};
    seconds=num(seconds,30,1,600);
    if(ep.spotify){
      if(!controller || current()===null) return {message:UNSEEN};
      pos=Math.max(0,pos-seconds); controller.seek(Math.floor(pos)); return {message:`Moved back to ${fmt(pos)}.`};
    }
    clipEnd=null; setPos(pos-seconds); return {message:`Moved back to ${fmt(pos)}.`};
  },
  add_note({text, at, field="note"}={}){
    text=str(text); field = field==="next" ? "next" : "note";
    if(!text) return {message:"Say the note after “note”."};
    if(rec.active) return noteRecording(text, field);
    if(!epOpened) return {message:NO_EPISODE};
    if(at===undefined) at=current();
    let m = moments.find(x=>x.id===lastTouched);
    if(!m){ const r=this.save_moment({at}); if(!r.moment) return {message:"Your note wasn't saved. "+r.message}; m=r.moment; }
    m[field] = m[field] ? m[field]+" "+text : text; changed();
    return {message:`${field==="note"?"Note":"Next step"} added to ${fmt(m.start)}: ${text}`};
  },
  list_moments(){
    const list = rec.active ? rec.current.clips : epOpened ? moments : null;
    if(!list) return {message:NO_EPISODE};
    if(!list.length) return {message: rec.active ? "No clips in this recording yet." : "You haven't saved anything from this episode yet."};
    return {message:`${list.length} saved from this ${rec.active?"recording":"episode"}.`, items:[...list].sort((a,b)=>a.start-b.start).map(m=>`${fmt(m.start)}  ${m.note || "No note yet"}`)};
  },
  pause_episode(){
    if(rec.active) return {message:"Say “stop recording” to end the recording."};
    if(!epOpened) return {message:NO_EPISODE};
    pauseEpisode(); return {message: current()===null ? "Paused." : `Paused at ${fmt(pos)}.`};
  },
  resume_episode(){
    if(!epOpened) return {message:NO_EPISODE};
    return resumeEpisode() ? {message:"Playing."} : {message:"The player isn't ready yet. Press play in it once."};
  },
  start_recording({title=""}={}){ return startRecording(str(title,200)); },
  stop_recording(){ return stopRecording(); },
  get_recording(){
    if(rec.active) return {message:"A recording is still running. Say “stop recording” first."};
    const r = targetRecording(); if(!r) return {message:"There are no recordings yet."};
    let total = 0; const lines = [];
    for(const l of r.transcript){ const s=`[${fmt(l.start)}] ${l.text}`; total+=s.length; if(total>12000){ lines.push("(Transcript cut short.)"); break; } lines.push(s); }
    const clips = [...r.clips].sort((a,b)=>a.start-b.start).map(c=>`${fmt(c.start)} to ${fmt(c.end)}: ${c.note || "no note"}${c.next?" (next step: "+c.next+")":""}`);
    return {message:`Recording “${r.title}”: ${fmt(r.duration)} long, ${plural(r.clips.length,"clip")}, ${r.transcript.length?"transcript below":"no transcript"}.`,
      items:["Clips:", ...(clips.length?clips:["None"]), "Transcript:", ...(lines.length?lines:["None"])]};
  },
  async save_episode_draft({title="", description="", show_notes=""}={}){
    const r = targetRecording(); if(!r) return {message:"There's no recording to attach this draft to."};
    r.draft = {title:str(title,200)||r.draft.title, description:str(description,4000)||r.draft.description, showNotes:str(show_notes,20000)||r.draft.showNotes};
    await saveRec(r); openRecording(r.id);
    return {message:`Episode draft saved to “${r.title}”. Review it before you publish.`};
  }
};
window.Marker = Marker;

function handleCommand(raw, at){
  const text = raw.trim(), t = text.toLowerCase().replace(/[.!?]+$/,""); let m;
  if(m = text.match(/^next step[:,]?\s+(.+)$/i)) return Marker.add_note({text:m[1], at, field:"next"});
  if(m = text.match(/^(?:add (?:a )?)?note(?: that)?[:,]?\s+(.+)$/i)) return Marker.add_note({text:m[1], at});
  if(m = t.match(/^save (?:that|this)$|^save the last (\d+) seconds?$|^clip (?:that|this)$/)) return Marker.save_moment({at, seconds:m[1]?+m[1]:30});
  if(m = t.match(/^(?:go back|rewind)(?: (\d+)(?: seconds?)?)?$/)) return Marker.rewind({seconds:m[1]?+m[1]:30});
  if(/what.*(saved|ideas)|^list (my )?(notes|moments|clips)$/.test(t)) return Marker.list_moments();
  if(/^start (a )?recording$/.test(t)) return Marker.start_recording();
  if(/^stop (the )?recording$/.test(t)) return Marker.stop_recording();
  if(t==="play"||t==="resume") return Marker.resume_episode();
  if(t==="pause"||t==="stop") return Marker.pause_episode();
  return {message:"MRKR didn't catch that. Try “save that”, “go back 30 seconds” or “note” followed by your idea."};
}
function say(msg, items){
  const c=$("card"); c.replaceChildren(el("div",{textContent:msg}));
  if(items) items.forEach(i=>c.append(el("div",{className:"time",textContent:i})));
}

/* Views */
function showView(name){
  view = name;
  ["podcasts","notes","record"].forEach(v=>$("view-"+v).hidden = v!==name);
  document.querySelectorAll(".side nav a").forEach(a=>{ if(a.dataset.view===name) a.setAttribute("aria-current","page"); else a.removeAttribute("aria-current"); });
  if(name==="podcasts") setSub(podSub);
  if(name==="notes") renderNotes();
  if(name==="record" && !rec.active && !openRecId) closeRecording();
  renderChips();
}
function setSub(s){
  podSub=s; $("browse").hidden=s!=="browse"; $("showView").hidden=s!=="show"; $("episodeView").hidden=s!=="episode";
  if(s==="browse") renderRecent();
}
function route(){
  const h = location.hash.slice(1), m = h.match(/^spotify=([A-Za-z0-9]{22})$/);
  if(m){ if(ep.spotify!==m[1] || !epOpened) openSpotify(m[1]); else { podSub="episode"; showView("podcasts"); } return; }
  showView(["notes","record"].includes(h) ? h : "podcasts");
}
window.addEventListener("hashchange", route);
function leaveEpisode(){
  setPlaying(false); writeJSON("marker:last", null);
  history.replaceState(null,"","#podcasts"); setSub(backTo); renderChips();
}

/* Rendering: episode */
function changed(){ store(); renderMoments(); renderMarks(); if(!$("exportBox").hidden) renderExport(); }
function renderMarks(){
  $("ranges").replaceChildren(...(ep.duration?moments:[]).map(m=>{ const d=el("div",{className:"range"}); d.style.left=(m.start/ep.duration*100)+"%"; d.style.width=((m.end-m.start)/ep.duration*100)+"%"; return d; }));
  $("transcript").querySelectorAll(".line").forEach((r,i)=>{ const l=ep.lines[i]; r.classList.toggle("saved", moments.some(m=>l.end>m.start && l.start<m.end)); });
}
function renderEpisode(){
  const sp=!!ep.spotify;
  document.body.classList.toggle("spotify", sp);
  $("spotifyBox").hidden=$("spotifyExtra").hidden=!sp; $("excerptOption").hidden=sp||!ep.lines.length;
  document.querySelector(".timeline").hidden=document.querySelector(".times").hidden=!ep.duration;
  $("epTitle").textContent = epName(); $("showName").textContent=ep.show||"";
  $("epTag").textContent = KIND[ep.kind] || "";
  $("epArt").replaceChildren(...(ep.kind==="apple"?[artEl(ep.art, ep.show, "thumb")]:[]));
  const link=$("epLink"); link.hidden = ep.kind!=="apple" || !safeUrl(ep.link); if(!link.hidden) link.href=ep.link;
  const facts = [ep.date && new Date(ep.date).toLocaleDateString(undefined,{year:"numeric",month:"long",day:"numeric"}), ep.duration && fmt(ep.duration), ep.genre].filter(Boolean).join(", ");
  $("epFacts").textContent = facts; $("epFacts").hidden = !facts;
  $("epAbout").hidden = !ep.description; $("epDesc").textContent = ep.description||"";
  if(ep.kind!=="apple") $("txStatus").textContent = "";
  if(sp) $("epLabel").value=ep.label||"";
  $("dur").textContent=fmt(ep.duration); $("seek").max=Math.floor(ep.duration); $("episodeLink").value=ep.link||"";
  nowIdx=-2;
  if(ep.lines.length) $("transcript").replaceChildren(...ep.lines.map(l=>{
    const b=el("button",{className:"line",type:"button"}, el("span",{className:"t time",textContent:fmt(l.start)}), el("span",{}, el("span",{className:"s",textContent:l.text})));
    b.onclick=()=>{ clipEnd=null; setPos(l.start); }; return b; }));
  else $("transcript").replaceChildren(el("div",{className:"empty",textContent:"No transcript for this episode. You can still save moments and add notes."}));
  renderChips();
}
function trim(m, key, delta){
  if(key==="start") m.start = clamp(m.start+delta,0,m.end-5>0?m.end-5:0);
  else m.end = clamp(m.end+delta,Math.min(m.start+5,limit()),limit());
  lastTouched=m.id; changed(); document.querySelector(`[data-k="${m.id}${key}${delta}"]`)?.focus();
}
const btn = (label,fn,cls="small") => el("button",{type:"button",className:cls,textContent:label,onclick:fn});
function renderMoments(){
  $("count").textContent = plural(moments.length,"moment");
  const list = [...moments].sort((a,b)=>a.start-b.start).map(m=>{
    const trimBtn=(label,key,d)=>{ const b=btn(label,()=>trim(m,key,d)); b.dataset.k=`${m.id}${key}${d}`; b.setAttribute("aria-label",`${d<0?"Move earlier":"Move later"}: ${key}`); return b; };
    const field=(key,label,ph)=>{ const id=key+m.id; const i=el(key==="note"?"textarea":"input",{id,value:m[key],placeholder:ph,rows:2}); if(key!=="note") i.type="text";
      i.oninput=()=>{ m[key]=i.value; lastTouched=m.id; store(); if(!$("exportBox").hidden) renderExport(); }; return [el("label",{htmlFor:id,textContent:label}), i]; };
    return el("article",{className:"moment"},
      el("div",{className:"moment-head"},
        el("div",{className:"row"}, el("span",{className:"stamp time",textContent:`${fmt(m.start)} to ${fmt(m.end)}`}), ...(m.example?[el("span",{className:"tag",textContent:"Example"})]:[])),
        el("div",{className:"row"}, ep.spotify ? btn("Jump to start",()=>jumpSpotify(m)) : btn("Play clip",()=>{ setPos(m.start); clipEnd=m.end; lastTouched=m.id; setPlaying(true); }),
          btn("Delete",()=>{ undo=m; moments=moments.filter(x=>x!==m); if(lastTouched===m.id) lastTouched=null; changed(); say("Moment deleted."); $("card").append(btn("Undo",()=>{ if(undo){ moments.push(undo); lastTouched=undo.id; undo=null; changed(); say("Moment restored."); }})); }))),
      ...(ep.lines.length?[el("blockquote",{textContent: excerpt(m) || "No transcript for this part."})]:[]),
      ...field("note","Why it mattered","What made you save this?"),
      ...field("next","Next step (optional)","What will you do with it?"),
      el("div",{className:"trim"},
        el("span",{}, "Start", trimBtn("−5s","start",-5), trimBtn("+5s","start",5)),
        el("span",{}, "End", trimBtn("−5s","end",-5), trimBtn("+5s","end",5))));
  });
  $("moments").replaceChildren(...(list.length?list:[el("div",{className:"empty",textContent: ep.spotify ? "Nothing saved yet. Play the episode. When you hear something useful, press Save last 30s or say “save that”." : "Play the episode. When you hear something useful, press S or say “save that”."})]));
}
function renderExport(){
  const out = ep.spotify ? [`# ${ep.label || "Podcast notes"}`] : [`# ${ep.title}`, `Show: ${ep.show}`]; if(ep.link) out.push(`Episode: ${ep.link}`);
  [...moments].sort((a,b)=>a.start-b.start).forEach(m=>{
    out.push("",`## ${fmt(m.start)} to ${fmt(m.end)}`, m.note || "_No note yet._");
    if(m.next) out.push("",`- [ ] ${m.next}`);
    if($("withExcerpts").checked && !ep.spotify && excerpt(m)) out.push("",`> ${excerpt(m)}`);
  });
  $("exportText").value=out.join("\n");
}

/* Opening episodes */
function openEpisode(next, fallback, {quiet=false}={}){
  setPlaying(false); clipEnd=null; heardAt=null; dropPlayer(); ep=next; $("linkError").textContent="";
  if(!next.spotify) pos=0;
  restore(fallback); renderEpisode(); renderMoments(); renderMarks(); if(next.spotify) pos=0; else setPos(next.sample?190:0);
  $("loader").hidden=true; $("exportBox").hidden=true;
  if(quiet) return;
  epOpened=true; indexEpisode(); writeJSON("marker:last", ep.id);
  history.replaceState(null,"", next.spotify ? "#spotify="+next.spotify : "#podcasts");
  podSub="episode"; showView("podcasts"); window.scrollTo(0,0);
}
function openSample(){ setPlaying(false); hasAudio=false; backTo="browse"; openEpisode(SAMPLE,EXAMPLES); say("Sample episode opened."); }
function openAppleEpisode(e){
  setPlaying(false); audio.pause(); hasAudio=false;
  openEpisode({id:e.id, kind:"apple", title:e.title, show:e.show, art:e.art, link:e.link, audioUrl:e.audioUrl, duration:e.duration||0, lines:[],
    feedUrl:e.feedUrl||"", guid:e.guid||"", description:e.description||"", date:e.date||"", genre:e.genre||""}, []);
  const mine = ep; loadTranscript(mine);
  audio.onloadedmetadata = ()=>{ if(ep===mine && isFinite(audio.duration) && audio.duration>0) setDuration(audio.duration); };
  audio.onerror = ()=>{ if(ep===mine) say("This episode's audio didn't load. Try another one, or open it in Apple Podcasts."); };
  hasAudio=true; audio.src=e.audioUrl; say("Episode opened. Press Play, then say “save that” when something is worth keeping.");
}
function reopen(id, meta){
  if(meta.kind==="sample") return openSample();
  if(meta.kind==="spotify" && meta.spotify) return openSpotify(meta.spotify);
  if(meta.kind==="apple" && safeUrl(meta.audioUrl)) return openAppleEpisode({id, ...meta});
}

/* Spotify episodes use Spotify's own player. MRKR saves only the link, times and the person's words. */
function parseSpotifyLink(raw){
  const s=raw.trim(); let m = s.match(/^spotify:episode:([A-Za-z0-9]{22})$/); if(m) return {id:m[1]};
  let u; try{ u=new URL(s); }catch(e){ return {error:"Paste a full Spotify episode link, such as https://open.spotify.com/episode/…"}; }
  if(u.hostname==="spotify.link") return {error:"Short spotify.link addresses don't work here. Open it, then copy the full open.spotify.com address."};
  if(u.protocol!=="https:" || u.hostname!=="open.spotify.com") return {error:"That isn't an open.spotify.com link."};
  m = u.pathname.match(/^(?:\/intl-[A-Za-z-]+)?(?:\/embed)?\/episode\/([A-Za-z0-9]{22})\/?$/);
  if(m) return {id:m[1]};
  if(/\/show\//.test(u.pathname)) return {error:"That's a link to a whole show. Copy the link for one episode."};
  return {error:"MRKR opens podcast episodes only. Copy an episode link."};
}
function loadSpotifyApi(){
  if(!spotifyApi) spotifyApi = new Promise((resolve,reject)=>{
    const script=el("script",{src:"https://open.spotify.com/embed/iframe-api/v1",async:true});
    const fail=()=>{ spotifyApi=null; script.remove(); reject(new Error("Spotify player script didn't load")); };
    const wait=setTimeout(fail,8000);
    window.onSpotifyIframeApiReady = api => { clearTimeout(wait); resolve(api); };
    script.onerror=()=>{ clearTimeout(wait); fail(); };
    document.body.append(script);
  });
  return spotifyApi;
}
function dropPlayer(){ openToken++; try{ controller?.destroy(); }catch(e){} controller=null; known=false; $("spotifyHost").replaceChildren(); }
async function showSpotifyPlayer(id){
  const token=openToken, slot=el("div"); $("spotifyHost").replaceChildren(slot);
  $("posStatus").textContent="Loading Spotify's player…";
  let api;
  try{ api = await loadSpotifyApi(); }
  catch(e){
    if(token!==openToken) return;
    const frame=el("iframe",{src:"https://open.spotify.com/embed/episode/"+id, height:232, title:"Spotify player"});
    frame.allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture";
    $("spotifyHost").replaceChildren(frame);
    $("posStatus").textContent="MRKR can't read the position from this player. Type the time below to save a moment."; return;
  }
  if(token!==openToken) return;
  $("posStatus").textContent="Press play in the Spotify player so MRKR can see where you are.";
  api.createController(slot, {uri:"spotify:episode:"+id, width:"100%", height:232}, made=>{
    if(token!==openToken){ made.destroy(); return; }
    controller=made;
    /* Read only: where the player is. */
    made.addListener("playback_update", e=>{
      const {position, duration} = e.data || {};
      if(token!==openToken || !(duration>0) || !isFinite(position)) return;
      if(!known && !(position>0)) return;
      known=true; pos=position/1000;
      if(ep.duration!==duration/1000) setDuration(duration/1000);
      const text=`MRKR sees you at ${fmt(pos)}.`; if($("posStatus").textContent!==text) $("posStatus").textContent=text;
      if(view==="notes") renderQuickTarget();
    });
  });
}
/* Only ever called from a click on the page. No voice tool or typed command reaches it. */
function jumpSpotify(m){
  lastTouched=m.id;
  if(!controller){ say(`MRKR can't move this player. Drag it to ${fmt(m.start)}.`); return; }
  controller.resume(); controller.seek(Math.floor(m.start));
}
function openSpotify(id){
  setPlaying(false); hasAudio=false; audio.pause(); backTo="browse";
  openEpisode({id:"spotify:"+id, kind:"spotify", spotify:id, label:"", duration:0, lines:[], link:"https://open.spotify.com/episode/"+id}, []);
  showSpotifyPlayer(id);
}

/* Apple Podcasts directory. JSONP, because Apple's search API is built for cross-site use that way. */
let jsonpN = 0;
function jsonp(url){
  return new Promise((resolve,reject)=>{
    const cb = "__markerApple"+(++jsonpN), s = document.createElement("script");
    const done = (err,data) => { clearTimeout(t); window[cb]=()=>{}; s.remove(); err ? reject(err) : resolve(data); };
    const t = setTimeout(()=>done(new Error("timeout")), 10000);
    window[cb] = d => done(null, d); s.onerror = () => done(new Error("load"));
    s.src = url + "&callback=" + cb; document.body.append(s);
  });
}
const artOf = x => safeUrl(x.artworkUrl600) || safeUrl(x.artworkUrl160) || safeUrl(x.artworkUrl100) || "";
function showCard(s){
  const b = el("button",{type:"button",className:"card"}, artEl(artOf(s), s.collectionName, ""),
    el("span",{className:"cap"}, el("strong",{textContent:s.collectionName||"Untitled show"}), el("span",{className:"sub",textContent:s.artistName||""})));
  b.onclick = () => openShow(s); return b;
}
$("searchForm").onsubmit = async e => {
  e.preventDefault();
  const term = $("searchInput").value.trim(); if(!term) return;
  $("searchStatus").textContent = "Searching Apple Podcasts…";
  try{
    const d = await jsonp(`https://itunes.apple.com/search?media=podcast&entity=podcast&limit=24&term=${encodeURIComponent(term)}`);
    const shows = (d.results||[]).filter(r=>r.collectionId);
    $("shows").replaceChildren(...shows.map(showCard));
    $("searchStatus").textContent = shows.length ? `${plural(shows.length,"show")} from Apple Podcasts. Pick one to see its episodes.` : "No shows found. Try other words.";
  }catch(err){ $("searchStatus").textContent = "Apple's podcast directory didn't answer. Check your connection and try again."; }
};
async function openShow(s){
  currentShow = s; setSub("show"); window.scrollTo(0,0);
  $("showArt").replaceChildren(artEl(artOf(s), s.collectionName, "big"));
  $("showTitle").textContent = s.collectionName||"Untitled show";
  $("showBy").textContent = [s.artistName, s.primaryGenreName].filter(Boolean).join(", ");
  const link=$("showLink"); link.hidden=!safeUrl(s.collectionViewUrl); if(!link.hidden) link.href=s.collectionViewUrl;
  $("episodes").replaceChildren(el("p",{className:"sub",textContent:"Loading episodes…"}));
  const token = ++showToken;
  try{
    const d = await jsonp(`https://itunes.apple.com/lookup?id=${encodeURIComponent(s.collectionId)}&media=podcast&entity=podcastEpisode&limit=50`);
    if(token!==showToken) return;
    const eps = (d.results||[]).filter(r=>r.wrapperType==="podcastEpisode" || r.kind==="podcast-episode");
    $("episodes").replaceChildren(...(eps.length ? eps.map(r=>episodeRow(r,s)) : [el("p",{className:"empty",textContent:"Apple didn't list any episodes for this show."})]));
  }catch(err){ if(token===showToken) $("episodes").replaceChildren(el("p",{className:"empty",textContent:"Episodes didn't load. Go back and try again."})); }
}
function episodeRow(r, s){
  const date = r.releaseDate ? new Date(r.releaseDate).toLocaleDateString(undefined,{year:"numeric",month:"short",day:"numeric"}) : "";
  const len = r.trackTimeMillis ? fmt(r.trackTimeMillis/1000) : "";
  const audioUrl = safeUrl(r.episodeUrl);
  const open = btn(audioUrl?"Open":"No audio", ()=>{ backTo="show"; openAppleEpisode({id:"apple:"+r.trackId, title:r.trackName||"Untitled episode", show:s.collectionName||"", art:artOf(r)||artOf(s), link:safeUrl(r.trackViewUrl)||safeUrl(s.collectionViewUrl), audioUrl, duration:(r.trackTimeMillis||0)/1000,
    feedUrl:safeUrl(r.feedUrl)||safeUrl(s.feedUrl), guid:r.episodeGuid||"", description:r.description||r.shortDescription||"", date:r.releaseDate||"", genre:s.primaryGenreName||""}); }, "");
  open.disabled = !audioUrl; open.setAttribute("aria-label", `Open ${r.trackName||"episode"}`);
  return el("div",{className:"ep-row"}, artEl(artOf(r)||artOf(s), r.trackName, "thumb"),
    el("div",{}, el("strong",{textContent:r.trackName||"Untitled episode"}), el("div",{className:"sub time",textContent:[date,len].filter(Boolean).join(", ")}), el("p",{textContent:r.description||r.shortDescription||""})),
    open);
}
function renderRecent(){
  const idx = readJSON("marker:index",{});
  const items = Object.entries(idx).filter(([,m])=>m.kind!=="file").sort((a,b)=>b[1].updated-a[1].updated).slice(0,10);
  $("recentBox").hidden = !items.length;
  $("recent").replaceChildren(...items.map(([id,m])=>{
    const b = el("button",{type:"button",className:"card"}, artEl(m.art, m.title, ""), el("span",{className:"cap"}, el("strong",{textContent:m.title}), el("span",{className:"sub",textContent:KIND[m.kind]||""})));
    b.onclick = () => { backTo="browse"; reopen(id,m); }; return b;
  }));
}

/* Publisher transcripts: the podcast:transcript tag in the show's own feed. */
let bridgeOn = false;
async function fetchText(url){
  try{ const r = await fetch(url); if(r.ok) return await r.text(); }catch(e){}
  if(bridgeOn){
    const r = await fetch("/api/fetch",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({url})});
    if(r.ok) return (await r.json()).text;
  }
  throw new Error("blocked");
}
function parseJsonTranscript(src){
  const segs = (JSON.parse(src).segments||[]).filter(s=>isFinite(s.startTime) && typeof s.body==="string");
  const lines = []; let cur = null;
  for(const s of segs){   /* join word-level segments into sentences */
    const end = isFinite(s.endTime) ? s.endTime : s.startTime;
    if(!cur || cur.speaker!==s.speaker || /[.!?]["”]?$/.test(cur.text) || end-cur.start>20){ cur={start:s.startTime, end, text:s.body.trim(), speaker:s.speaker}; lines.push(cur); }
    else { cur.text += " " + s.body.trim(); cur.end = end; }
  }
  return lines.map(({start,end,text})=>({start,end,text})).filter(l=>l.text);
}
async function loadTranscript(target){
  const status = msg => { if(ep===target) $("txStatus").textContent = msg; };
  if(!target.feedUrl){ status("No transcript: this show doesn't list a feed."); return; }
  status("Looking for the publisher's transcript…");
  try{
    const doc = new DOMParser().parseFromString(await fetchText(target.feedUrl), "text/xml");
    const bare = u => (u||"").split("?")[0].replace(/^https?:\/\//,"");
    const item = [...doc.getElementsByTagName("item")].find(it =>
      (target.guid && it.getElementsByTagName("guid")[0]?.textContent.trim()===target.guid) ||
      (target.audioUrl && bare(it.getElementsByTagName("enclosure")[0]?.getAttribute("url"))===bare(target.audioUrl)) ||
      it.getElementsByTagName("title")[0]?.textContent.trim()===target.title);
    if(!item){ status("No transcript: this episode isn't in the show's feed."); return; }
    const tags = [...item.getElementsByTagName("podcast:transcript")].map(x=>({url:safeUrl(x.getAttribute("url")), type:(x.getAttribute("type")||"").toLowerCase()})).filter(x=>x.url);
    const pick = ["text/vtt","application/x-subrip","application/srt","application/json"].map(k=>tags.find(x=>x.type===k)).find(Boolean);
    if(!pick){ status(tags.length ? "The publisher's transcript has no timings, so MRKR can't line it up." : "The publisher doesn't provide a transcript for this episode."); return; }
    const raw = await fetchText(pick.url);
    const lines = pick.type==="application/json" ? parseJsonTranscript(raw) : parseTranscript(raw);
    if(ep!==target) return;
    if(!lines.length){ status("The publisher's transcript couldn't be read."); return; }
    ep.lines = lines; renderEpisode(); renderMoments(); renderMarks(); tickUI();
    status("Transcript from the publisher's feed.");
  }catch(err){
    status(bridgeOn ? "The show's feed didn't load." : "The show's feed blocks other websites. Run MRKR on your computer (npm start) to load transcripts.");
  }
}

/* Loading a person's own episode */
function parseTranscript(src){
  const sec = s => s.replace(",",".").split(":").reduce((a,p)=>a*60+parseFloat(p),0);
  return src.replace(/\r/g,"").split(/\n\n+/).map(block=>{
    const rows=block.split("\n"), i=rows.findIndex(r=>r.includes("-->")); if(i<0) return null;
    const [a,b]=rows[i].split("-->").map(s=>sec(s.trim().split(/\s+/)[0]));
    const text=rows.slice(i+1).join(" ").replace(/<[^>]+>/g,"").trim();
    return text && isFinite(a) && isFinite(b) ? {start:a,end:b,text} : null;
  }).filter(Boolean);
}
$("openEpisode").onclick = async ()=>{
  const a=$("audioFile").files[0], tf=$("transcriptFile").files[0], err=$("loadError"); err.textContent="";
  if(!a){ err.textContent="Choose an audio file first."; return; }
  const lines = tf ? parseTranscript(await tf.text()) : [];
  if(tf && !lines.length){ err.textContent="No timed lines found. Check that the transcript is .vtt or .srt."; return; }
  setPlaying(false); if(audio.src.startsWith("blob:")) URL.revokeObjectURL(audio.src);
  audio.onloadedmetadata=()=>{ if(!isFinite(audio.duration)){ err.textContent="Couldn't read this file's length. Try an MP3."; return; }
    hasAudio=true; backTo="browse"; openEpisode({id:a.name+":"+a.size, kind:"file", title:a.name.replace(/\.[^.]+$/,""), show:"Your episode", duration:audio.duration, lines, sample:false, link:""}, []); say("Episode loaded."); };
  audio.onerror=()=>{ err.textContent="This browser can't play that file. Try an MP3."; };
  hasAudio=false; audio.src=URL.createObjectURL(a);
};

/* Notes */
function gatherNotes(){
  const groups = [];
  for(const [id,meta] of Object.entries(readJSON("marker:index",{}))){
    const items = readJSON("marker:"+id,{}).moments || [];
    if(items.length) groups.push({id, meta, kind:meta.kind, title:meta.title, sub:meta.show, art:meta.art, updated:meta.updated, link:meta.link, items});
  }
  for(const r of recordings) if(r.clips.length) groups.push({id:r.id, kind:"recording", title:r.title, sub:"", updated:Date.parse(r.created), items:r.clips});
  return groups.sort((a,b)=>b.updated-a.updated);
}
function renderQuickTarget(){
  $("quickTarget").textContent = rec.active ? `Adds a clip to your recording at ${fmt(recElapsed())}.`
    : epOpened ? `Adds a moment to “${epName()}” at ${current()===null ? "the time Spotify reports" : fmt(current())}.`
    : "Open an episode or start a recording first.";
}
function renderNotes(){
  renderQuickTarget();
  const q = $("noteSearch").value.trim().toLowerCase();
  const groups = gatherNotes().map(g=>({...g, items:g.items.filter(i=>!q || [g.title,g.sub,i.note,i.next].join(" ").toLowerCase().includes(q))})).filter(g=>g.items.length);
  $("allNotes").replaceChildren(...(groups.length ? groups.map(g=>{
    const open = g.kind==="recording" ? btn("Open",()=>{ location.hash="#record"; openRecording(g.id); }) : g.kind==="file" ? el("span",{className:"tag",textContent:"Load the file to play"}) : btn("Open",()=>{ backTo="browse"; reopen(g.id,g.meta); });
    return el("article",{className:"panel note-group"},
      el("div",{className:"group-head"}, artEl(g.art, g.title, "thumb"), el("div",{}, el("h3",{textContent:g.title}), el("div",{className:"sub",textContent:[g.sub, KIND[g.kind]].filter(Boolean).join(", ")})), open),
      ...[...g.items].sort((a,b)=>a.start-b.start).map(i=>el("div",{className:"note-row"},
        el("span",{className:"stamp time",textContent:fmt(i.start)}),
        el("div",{}, el("div",{textContent:i.note||"No note yet"}), ...(i.next?[el("div",{className:"sub",textContent:"Next step: "+i.next})]:[])))));
  }) : [el("p",{className:"empty",textContent: q ? "No notes match that search." : "No notes yet. Save a moment in an episode or clip part of a recording."})]));
}
function notesMarkdown(){
  return gatherNotes().map(g=>[`# ${g.title}`, ...(g.sub?[`Show: ${g.sub}`]:[]), ...(g.link?[`Link: ${g.link}`]:[]),
    ...[...g.items].sort((a,b)=>a.start-b.start).flatMap(i=>["",`## ${fmt(i.start)} to ${fmt(i.end)}`, i.note||"_No note yet._", ...(i.next?["",`- [ ] ${i.next}`]:[])])].join("\n")).join("\n\n");
}
$("noteSearch").oninput = renderNotes;
$("exportAllBtn").onclick = () => { $("allExportBox").hidden=false; $("allExport").value = notesMarkdown() || "No notes yet."; $("copyAllMsg").textContent=""; };
$("copyAll").onclick = () => copyText($("allExport"), $("copyAllMsg"));
$("quickForm").onsubmit = e => {
  e.preventDefault();
  const text = $("quickNote").value.trim();
  if(!text){ $("quickMsg").textContent="Write or dictate a note first."; return; }
  const r = Marker.save_moment({note:text}); $("quickMsg").textContent = r.message;
  if(r.moment){ $("quickNote").value=""; renderNotes(); }
};
async function copyText(area, msg){
  try{ await navigator.clipboard.writeText(area.value); msg.textContent="Copied."; }
  catch(e){ area.select(); msg.textContent="Press Ctrl+C or Command+C to copy the selected text."; }
}

/* Browser dictation. VoiceOS dictation also types into any of these text boxes. */
function dictation(button, field, msg){
  if(!SR){ button.disabled=true; button.title="This browser has no built-in dictation. Your VoiceOS dictation key still works in the text box."; return; }
  let s = null;
  button.onclick = () => {
    if(s){ s.stop(); return; }
    if(rec.active){ msg.textContent="Dictation is off while recording, because the live transcript is using the microphone."; return; }
    s = new SR(); s.lang = navigator.language || "en-US"; s.continuous = true; s.interimResults = false;
    const base = field.value.trim();
    s.onresult = e => { let t=""; for(let i=0;i<e.results.length;i++) if(e.results[i].isFinal) t+=e.results[i][0].transcript; field.value = [base, t.trim()].filter(Boolean).join(" "); };
    s.onerror = e => { msg.textContent = e.error==="not-allowed" ? "Dictation needs microphone permission." : "Dictation stopped."; };
    s.onend = () => { s=null; button.textContent="Dictate"; button.setAttribute("aria-pressed","false"); };
    button.textContent="Stop dictating"; button.setAttribute("aria-pressed","true");
    try{ s.start(); }catch(err){ s.onend(); }
  };
}
dictation($("dictateBtn"), $("quickNote"), $("quickMsg"));

/* Record: the browser records. VoiceOS can start, stop, clip and draft through the tools above. */
const recElapsed = () => rec.active ? (performance.now()-rec.startedAt)/1000 : 0;
const targetRecording = () => recordings.find(x=>x.id===openRecId) || recordings[0] || null;
async function startRecording(title=""){
  if(rec.active) return {message:"Already recording."};
  if(!$("consent").checked){ location.hash="#record"; return {message:"Tick the box confirming everyone agreed to be recorded, then start again."}; }
  if(!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return {message:"This browser can't record audio here."};
  let stream;
  try{ stream = await navigator.mediaDevices.getUserMedia({audio:true}); }
  catch(e){ return {message:"MRKR couldn't use the microphone. Check the browser's microphone permission."}; }
  const mime = ["audio/webm;codecs=opus","audio/webm","audio/mp4"].find(t=>MediaRecorder.isTypeSupported(t)) || "";
  const recorder = new MediaRecorder(stream, mime ? {mimeType:mime} : {});
  const name = title || $("recTitle").value.trim() || "Conversation, " + new Date().toLocaleString(undefined,{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"});
  rec = {active:true, stream, recorder, chunks:[], startedAt:performance.now(), speech:null,
    current:{id:"rec-"+Date.now(), title:name, created:new Date().toISOString(), duration:0, transcript:[], clips:[], nextClip:1, lastClip:null, draft:{title:"",description:"",showNotes:""}, mime:recorder.mimeType||mime||"audio/webm"}};
  recorder.ondataavailable = e => { if(e.data.size) rec.chunks.push(e.data); };
  recorder.start(1000);
  if($("transcribe").checked) startSpeech();
  recTimer = setInterval(renderRecLive, 500);
  closeRecording(); renderRecControls(); renderRecLive(); renderLive();
  return {message:"Recording. Say “save that” or press Clip to keep a moment."};
}
async function stopRecording(){
  if(!rec.active) return {message:"Nothing is recording."};
  const r = rec, item = r.current; item.duration = recElapsed(); r.active = false;
  clearInterval(recTimer); stopSpeech(r);
  const stopped = new Promise(res => r.recorder.onstop = res); r.recorder.stop(); await stopped;
  r.stream.getTracks().forEach(t=>t.stop());
  item.blob = new Blob(r.chunks, {type:item.mime});
  rec = {active:false}; recordings.unshift(item);
  renderRecControls(); renderRecordings(); await saveRec(item); openRecording(item.id);
  return {message:`Saved a ${fmt(item.duration)} recording with ${plural(item.clips.length,"clip")}.`};
}
function startSpeech(){
  if(!SR){ $("recStatus").textContent="This browser has no live transcript. The recording still works."; return; }
  const s = new SR(); s.continuous = true; s.interimResults = true; s.lang = navigator.language || "en-US";
  let segStart = null;
  s.onresult = e => {
    let interim = "";
    for(let i=e.resultIndex;i<e.results.length;i++){
      const r = e.results[i]; if(segStart===null) segStart = recElapsed();
      if(r.isFinal){ const text=r[0].transcript.trim(); if(text) rec.current.transcript.push({start:segStart, end:recElapsed(), text}); segStart=null; }
      else interim += r[0].transcript;
    }
    renderLive(interim);
  };
  s.onerror = e => { if(e.error==="not-allowed"||e.error==="service-not-allowed"){ rec.speech=null; $("recStatus").textContent="The live transcript is blocked in this browser. The recording still works."; } };
  s.onend = () => { if(rec.active && rec.speech===s) try{ s.start(); }catch(err){} };
  rec.speech = s; try{ s.start(); }catch(err){}
}
function stopSpeech(r){ const s=r.speech; r.speech=null; try{ s?.stop(); }catch(e){} }
function clipRecording({seconds=45, note="", at}={}){
  const c = rec.current, end = Math.max(0, at===undefined||at===null ? recElapsed() : at);
  const clip = {id:c.nextClip++, start:Math.max(0,end-seconds), end, note, next:""};
  if(end-clip.start<1) return {message:"Nothing to clip yet. Record a little first."};
  c.clips.push(clip); c.lastClip = clip.id; renderRecLive();
  return {message:`Clipped ${fmt(clip.start)} to ${fmt(end)} of the recording.` + (note?" Your note is attached.":" Say “note” and why it mattered."), moment:clip};
}
function noteRecording(text, field){
  let c = rec.current.clips.find(x=>x.id===rec.current.lastClip);
  if(!c){ const r=clipRecording({}); if(!r.moment) return {message:"Your note wasn't saved. "+r.message}; c=r.moment; }
  c[field] = c[field] ? c[field]+" "+text : text; renderRecLive();
  return {message:`${field==="note"?"Note":"Next step"} added to the clip at ${fmt(c.start)}: ${text}`};
}
function renderRecControls(){
  const on = rec.active;
  $("recBtn").textContent = on ? "Stop recording" : "Start recording"; $("recBtn").classList.toggle("stop", on);
  $("clipBtn").disabled = !on; $("recTime").hidden = !on; $("liveBox").hidden = !on; $("recDot").hidden = !on;
  ["consent","transcribe","recTitle"].forEach(id=>$(id).disabled=on);
  if(!on) $("recStatus").textContent = "";
  renderChips();
}
function renderRecLive(){
  if(!rec.active) return;
  $("recTime").textContent = fmt(recElapsed());
  const c = rec.current;
  $("liveClips").textContent = c.clips.length ? `${plural(c.clips.length,"clip")} so far: ` + c.clips.map(x=>fmt(x.start)+(x.note?" ("+x.note+")":"")).join("; ") : "No clips yet. Press Clip or say “save that”.";
  if(view==="notes") renderQuickTarget();
}
function renderLive(interim=""){
  const lines = rec.current.transcript.slice(-8).map(l=>el("p",{}, el("span",{className:"t time",textContent:fmt(l.start)}), l.text));
  if(interim) lines.push(el("p",{className:"interim",textContent:interim}));
  $("liveTranscript").replaceChildren(...(lines.length ? lines : [el("p",{className:"sub",textContent: rec.speech ? "Listening…" : "No live transcript."})]));
}
function renderRecordings(){
  $("recList").replaceChildren(...(recordings.length ? recordings.map(r=>{
    const b = el("button",{type:"button",className:"rec-row"}, el("strong",{textContent:r.title}),
      el("span",{className:"sub time",textContent:`${new Date(r.created).toLocaleDateString()}, ${fmt(r.duration)}, ${plural(r.clips.length,"clip")}`}));
    b.onclick = () => openRecording(r.id); return b;
  }) : [el("p",{className:"empty",textContent:"No recordings yet."})]));
}
function closeRecording(){
  openRecId = null; $("recHome").hidden = false; $("recDetail").hidden = true; $("recAudio").pause?.();
}
function openRecording(id){
  const r = recordings.find(x=>x.id===id); if(!r) return;
  openRecId = id; if(location.hash!=="#record") history.replaceState(null,"","#record");
  showView("record"); $("recHome").hidden = true; $("recDetail").hidden = false;
  if(recUrl) URL.revokeObjectURL(recUrl);
  recUrl = r.blob ? URL.createObjectURL(r.blob) : null;
  $("recAudio").src = recUrl || "";
  const dl = $("recDownload"); dl.hidden = !recUrl;
  if(recUrl){ dl.href = recUrl; dl.download = (r.title.replace(/[^\w -]+/g,"").trim() || "recording") + (r.mime.includes("mp4") ? ".m4a" : ".webm"); }
  $("recName").value = r.title; $("draftMsg").textContent = "";
  $("draftTitle").value = r.draft.title; $("draftDesc").value = r.draft.description; $("draftNotes").value = r.draft.showNotes;
  renderRecDetail(r); window.scrollTo(0,0);
}
function renderRecDetail(r){
  const player = $("recAudio");
  $("recTranscript").replaceChildren(...(r.transcript.length ? r.transcript.map(l=>{
    const b = el("button",{type:"button",className:"line"}, el("span",{className:"t time",textContent:fmt(l.start)}), el("span",{textContent:l.text}));
    b.onclick = () => { recClipEnd=null; player.currentTime = l.start; }; return b;
  }) : [el("p",{className:"empty",textContent:"No transcript for this recording."})]));
  const textOf = c => r.transcript.filter(l=>l.end>c.start && l.start<c.end).map(l=>l.text).join(" ");
  $("recClips").replaceChildren(...(r.clips.length ? [...r.clips].sort((a,b)=>a.start-b.start).map(c=>{
    const note = el("textarea",{id:"clipnote"+c.id, value:c.note, rows:2, placeholder:"Why it mattered"});
    note.oninput = () => { c.note = note.value; saveSoon(r); };
    const move = (key,d) => { if(key==="start") c.start=clamp(c.start+d,0,Math.max(0,c.end-2)); else c.end=clamp(c.end+d,c.start+2,r.duration||c.end+d); saveRec(r); renderRecDetail(r); };
    return el("article",{className:"clip"},
      el("div",{className:"moment-head"}, el("span",{className:"stamp time",textContent:`${fmt(c.start)} to ${fmt(c.end)}`}),
        el("div",{className:"row"}, btn("Play clip",()=>{ player.currentTime=c.start; recClipEnd=c.end; player.play().catch(()=>{}); }),
          btn("Delete",()=>{ r.clips = r.clips.filter(x=>x!==c); saveRec(r); renderRecDetail(r); }))),
      ...(textOf(c)?[el("blockquote",{textContent:textOf(c)})]:[]),
      el("label",{htmlFor:note.id,textContent:"Why it mattered"}), note,
      el("div",{className:"trim"}, el("span",{},"Start",btn("−5s",()=>move("start",-5)),btn("+5s",()=>move("start",5))), el("span",{},"End",btn("−5s",()=>move("end",-5)),btn("+5s",()=>move("end",5)))));
  }) : [el("p",{className:"empty",textContent:"No clips. Next time, press Clip or say “save that” while recording."})]));
}
$("recAudio").addEventListener("timeupdate", () => { const p=$("recAudio"); if(recClipEnd!==null && p.currentTime>=recClipEnd){ recClipEnd=null; p.pause(); } });
$("recBtn").onclick = async () => { const r = rec.active ? await stopRecording() : await startRecording(); $("recStatus").textContent = r.message; say(r.message); };
$("clipBtn").onclick = () => say(Marker.save_moment().message);
$("recBackBtn").onclick = closeRecording;
$("recName").oninput = () => { const r=targetRecording(); if(!r) return; r.title = $("recName").value.trim() || r.title; saveSoon(r); renderRecordings(); };
[["draftTitle","title"],["draftDesc","description"],["draftNotes","showNotes"]].forEach(([id,key])=>{ $(id).oninput = () => { const r=targetRecording(); if(r){ r.draft[key]=$(id).value; saveSoon(r); } }; });
$("draftFill").onclick = () => {
  const r = targetRecording(); if(!r) return;
  const clips = [...r.clips].sort((a,b)=>a.start-b.start);
  const line = c => c.note || r.transcript.find(l=>l.end>c.start && l.start<c.end)?.text || "Clip";
  const fill = {title:r.title, description:clips.find(c=>c.note)?.note || r.transcript[0]?.text || "",
    showNotes:[clips.length?"In this episode:":"", ...clips.map(c=>`${fmt(c.start)} ${line(c)}`), "", `Recorded ${new Date(r.created).toLocaleDateString()}.`].join("\n").trim()};
  [["draftTitle","title"],["draftDesc","description"],["draftNotes","showNotes"]].forEach(([id,key])=>{ if(!$(id).value.trim()){ $(id).value=fill[key]; r.draft[key]=fill[key]; } });
  saveRec(r); $("draftMsg").textContent = "Filled the empty fields.";
};
$("draftCopy").onclick = () => { const area = el("textarea",{value:[$("draftTitle").value, "", $("draftDesc").value, "", $("draftNotes").value].join("\n").trim()}); copyText(area, $("draftMsg")); };
$("recDelete").onclick = async e => {
  const b = e.currentTarget, r = targetRecording(); if(!r) return;
  if(b.dataset.armed!=="1"){ b.dataset.armed="1"; b.textContent="Press again to delete"; setTimeout(()=>{ b.dataset.armed=""; b.textContent="Delete recording"; },4000); return; }
  b.dataset.armed=""; b.textContent="Delete recording";
  recordings = recordings.filter(x=>x!==r); await DB.del(r.id).catch(()=>{}); closeRecording(); renderRecordings(); say("Recording deleted.");
};
window.addEventListener("beforeunload", e => { if(rec.active){ e.preventDefault(); e.returnValue=""; } });

/* Wiring */
$("play").onclick=()=>{ clipEnd=null; setPlaying(!playing); };
$("back").onclick=()=>{ clipEnd=null; setPos(pos-15); };
$("fwd").onclick=()=>{ clipEnd=null; setPos(pos+15); };
$("seek").oninput=e=>{ clipEnd=null; setPos(+e.target.value); };
$("saveBtn").onclick=()=>say(Marker.save_moment().message);
$("loadBtn").onclick=()=>{ $("loader").hidden=!$("loader").hidden; };
$("sampleBtn").onclick=openSample;
$("backBtn").onclick=leaveEpisode;
$("showBackBtn").onclick=()=>setSub("browse");
$("exportBtn").onclick=()=>{ $("exportBox").hidden=false; $("copyMsg").textContent=""; renderExport(); window.scrollTo(0,0); };
$("closeExport").onclick=()=>$("exportBox").hidden=true;
$("withExcerpts").onchange=renderExport;
$("episodeLink").oninput=e=>{ ep.link=e.target.value.trim(); store(); renderExport(); };
$("copyBtn").onclick=()=>copyText($("exportText"), $("copyMsg"));
$("linkForm").onsubmit = e => {
  e.preventDefault();
  const r=parseSpotifyLink($("spotifyLink").value); $("linkError").textContent=r.error||"";
  if(r.id){ openSpotify(r.id); $("spotifyLink").value=""; say("Episode opened."); }
};
$("manualForm").onsubmit = e => {
  e.preventDefault();
  const m=$("atTime").value.trim().match(/^(?:(\d{1,2}):(?=\d{1,2}:))?(\d{1,3}):([0-5]\d)$/);
  if(!m){ say("Type the time as minutes and seconds, such as 12:34."); return; }
  const r=Marker.save_moment({at:(+(m[1]||0))*3600 + (+m[2])*60 + (+m[3])}); say(r.message); if(r.moment) $("atTime").value="";
};
$("epLabel").oninput = e => { if(!ep.spotify) return; ep.label=e.target.value.trim(); $("epTitle").textContent=epName(); store(); if(!$("exportBox").hidden) renderExport(); };
$("cmd").oninput=e=>{ if(!e.target.value) heardAt=null; else if(heardAt===null) heardAt = rec.active ? recElapsed() : current(); };
async function send(text){ if(!text.trim()) return; const at = heardAt ?? (rec.active ? recElapsed() : current()); heardAt=null; const r = await handleCommand(text, at); say(r.message, r.items); }
$("cmdForm").onsubmit=e=>{ e.preventDefault(); send($("cmd").value); $("cmd").value=""; };
function renderChips(){
  const list = rec.active ? ["Save that","Note that this is a good quote","What have I saved?","Stop recording"]
    : view==="record" ? ["Start recording","What have I saved?"]
    : ep.spotify && epOpened ? ["Save that","Note that this is worth coming back to","Play","Go back 30 seconds","What have I saved?"]
    : ["Save that","Note that we should try this during onboarding","Play","Go back 30 seconds","Next step: draft the template","What have I saved?"];
  $("chips").replaceChildren(...list.map(c=>el("button",{type:"button",textContent:c,onclick:()=>{ heardAt=null; send(c); }})));
}
document.addEventListener("keydown",e=>{
  if(e.target.closest("input,textarea,button,a") || e.metaKey||e.ctrlKey||e.altKey || view!=="podcasts" || podSub!=="episode") return;
  if(e.code==="Space"){ e.preventDefault(); $("play").click(); } else if(e.key.toLowerCase()==="s") $("saveBtn").click();
});

/* Start: sample loaded in the background; reopen the last episode on reload. */
openEpisode(SAMPLE, EXAMPLES, {quiet:true});
{
  const h = location.hash.slice(1), last = readJSON("marker:last", null), meta = last && readJSON("marker:index",{})[last];
  if((h==="" || h==="podcasts") && meta && meta.kind!=="file") reopen(last, meta); else route();
}
DB.all().then(list => {
  recordings = (list||[]).map(r=>({transcript:[], clips:[], draft:{title:"",description:"",showNotes:""}, nextClip:1, ...r})).sort((a,b)=>b.created.localeCompare(a.created));
  renderRecordings(); if(view==="notes") renderNotes();
}).catch(()=>{ renderRecordings(); });
renderRecordings();

/* Voice bridge: only when the page is served by server/bridge.mjs on this computer. */
if(location.protocol==="http:" && ["127.0.0.1","localhost"].includes(location.hostname)){
  const events = new EventSource("/events");
  events.onopen = () => { bridgeOn = true; $("bridge").textContent = "Voice bridge ready."; };
  events.onerror = () => { bridgeOn = false; $("bridge").textContent = "Voice bridge off. Type commands to try MRKR."; };
  events.onmessage = async e => {
    const {id, tool, args} = JSON.parse(e.data);
    let result;
    try{ result = typeof Marker[tool]==="function" ? await Marker[tool](args||{}) : {message:"Unknown tool."}; }
    catch(err){ result = {message:"MRKR couldn't run that command."}; }
    if(!result?.message) result = {message:"Done."};
    say(result.message, result.items);
    fetch("/api/result",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id,result:{message:result.message, items:result.items}})});
  };
}
