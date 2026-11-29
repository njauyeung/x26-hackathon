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
let pendingPlay = false;
let known = false, controller = null, openToken = 0, spotifyApi = null, epOpened = false, embedPaused = true, follow = null;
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
const UNSEEN = "MRKR can't see where you are yet. Press play in the Spotify player first.";
const NO_EPISODE = "Open an episode first, or start a recording.";
const linesIn = (a,b) => ep.lines.filter(l => l.end > a && l.start < b);
const excerpt = m => linesIn(m.start,m.end).map(l=>l.text).join(" ");
const epName = () => ep.spotify ? ep.label || ep.title || "Your Spotify episode" : ep.title;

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
  playing = on; renderDock();
  clearInterval(timer);
  if(ep.spotify){ playing = false; return; }
  if(hasAudio){ if(on) audio.play().catch(()=>{ setPlaying(false); say("The browser blocked playback. Press Play again."); }); else audio.pause(); }
  else if(on){ let last = performance.now(); timer = setInterval(()=>{ const t = performance.now(); pos += (t-last)/1000; last = t; checkEnd(); tickUI(); },250); }
}
let endedFor = null;
function checkEnd(){
  if(clipEnd!==null && pos>=clipEnd){ clipEnd=null; setPlaying(false); }
  if(ep.duration && pos>=ep.duration){ pos=ep.duration; setPlaying(false); }
  if(ep.duration && pos>=ep.duration-1 && endedFor!==ep.id && epOpened){   /* end of episode: point to the review */
    endedFor = ep.id; renderReview();
    if(moments.length) say(`Episode finished. Your ${plural(moments.length,"bookmark")} are listed in order under the player.`);
  }
}
function renderReview(){
  const done = endedFor===ep.id && moments.length;
  $("reviewNote").hidden = !done;
  if(done) $("reviewNote").textContent = `Episode finished. Here are your ${plural(moments.length,"bookmark")} in order. Tap a time to hear that part again.`;
}
audio.addEventListener("timeupdate",()=>{ if(hasAudio){ pos=audio.currentTime; checkEnd(); tickUI(); }});
audio.addEventListener("ended",()=>setPlaying(false));
function setDuration(d){
  ep.duration=d; $("dur").textContent=fmt(d); $("seek").max=Math.floor(d);
  document.querySelector(".progress").hidden=$("pins").hidden=!d; renderMarks();
}

let nowIdx = -2;
function tickUI(){
  $("pos").textContent = fmt(pos); setScrub($("seek"), pos, ep.duration);
  const i = ep.lines.findIndex(l => pos>=l.start && pos<l.end);
  if(i!==nowIdx){
    const rows = $("transcript").querySelectorAll(".line");
    rows[nowIdx]?.classList.remove("now"); rows[i]?.classList.add("now"); nowIdx=i;
    if(rows[i]){ const box=$("transcript"); box.scrollTop = rows[i].offsetTop - box.clientHeight/2; }
  }
  renderDock();
}

const isPlayingNow = () => ep.spotify ? (follow ? follow.playing && known : !!controller && known && !embedPaused) : playing;
function pauseEpisode(){
  if(follow) followControl("pause");
  else if(ep.spotify){ try{ controller?.pause(); embedPaused=true; }catch(e){} }
  else setPlaying(false);
  renderDock();
}
/* One place that moves the playhead, whatever is playing. */
function seekTo(s){
  s = Math.max(0, ep.duration ? Math.min(s, ep.duration) : s);
  if(follow){ pos = s; followControl("seek", s); return true; }
  if(ep.spotify){ if(!controller) return false; pos = s; controller.seek(Math.floor(s)); return true; }
  clipEnd = null; setPos(s); return true;
}
function playFrom(m){
  lastTouched = m.id;
  if(ep.spotify) return jumpSpotify(m);
  clipEnd = null; setPos(m.start); setPlaying(true);
}
function resumeEpisode(){
  if(follow){ followControl("play"); return true; }
  if(ep.spotify){ if(!controller) return false; controller.resume(); return true; }
  setPlaying(true); return true;
}

/* Voice tools. The MCP server and the local API call these through the bridge. */
const Marker = {
  save_moment({seconds=30, at, note="", pause}={}){
    seconds=num(seconds,30,5,300); note=str(note); pause = pause ?? !note;   /* no note yet: pause so you can say one */
    if(rec.active) return clipRecording({seconds, note, at});
    if(!epOpened) return {message:NO_EPISODE};
    if(at===undefined) at=current();
    if(at===null) return {message:UNSEEN};
    const end = clamp(Math.round(at),0,limit()), start = Math.max(0,end-seconds);
    if(end-start<1) return {message:"Nothing to save yet. Play a little of the episode first."};
    const m = {id:nextId++, start, end, note, next:""}; moments.push(m); lastTouched=m.id; changed();
    if(pause) pauseEpisode();
    return {message:`Saved ${fmt(start)} to ${fmt(end)}.` + (pause?" Paused.":"") + (note?" Your note is attached.":" Say what you think, then “go”."), moment:m};
  },
  rewind({seconds=30}={}){
    if(rec.active) return {message:"MRKR can't rewind a live recording."};
    if(!epOpened) return {message:NO_EPISODE};
    seconds=num(seconds,30,1,3600);
    if(current()===null || !seekTo(pos-seconds)) return {message:UNSEEN};
    return {message:`Moved back to ${fmt(pos)}.`};
  },
  skip_forward({seconds=30}={}){
    if(rec.active) return {message:"MRKR can't skip in a live recording."};
    if(!epOpened) return {message:NO_EPISODE};
    seconds=num(seconds,30,1,3600);
    if(current()===null || !seekTo(pos+seconds)) return {message:UNSEEN};
    return {message:`Skipped ahead to ${fmt(pos)}.`};
  },
  add_note({text, at}={}){
    text=str(text);
    if(!text) return {message:"Say the note after “note”."};
    if(rec.active) return noteRecording(text);
    if(!epOpened) return {message:NO_EPISODE};
    if(at===undefined) at=current();
    let m = moments.find(x=>x.id===lastTouched);
    if(!m){ const r=this.save_moment({at}); if(!r.moment) return {message:"Your note wasn't saved. "+r.message}; m=r.moment; }
    m.note = m.note ? m.note+" "+text : text; changed();
    return {message:`Note added to ${fmt(m.start)}: ${text}`};
  },
  list_moments(){
    const list = rec.active ? rec.current.clips : epOpened ? moments : null;
    if(!list) return {message:NO_EPISODE};
    if(!list.length) return {message: rec.active ? "No clips in this recording yet." : "No bookmarks in this episode yet."};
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
  play_podcast({query}={}){ return playByName(str(query,200)); },
  find_podcasts({query=""}={}){ return findPodcasts(str(query,200)); },
  list_episodes(){
    const rows = podSub==="show" || backTo==="show" ? [...$("episodes").querySelectorAll(".ep-row[data-name]")] : [];
    if(!rows.length) return {message:"Open a show first, or say “play” and a show's name."};
    return {message:`${plural(rows.length,"episode")} of ${$("showTitle").textContent}, newest first.`,
      items: rows.slice(0,15).map((r,i)=>`${i+1}. ${r.dataset.name}${r.dataset.when?" ("+r.dataset.when+")":""}${r.dataset.about?": "+r.dataset.about:""}`)};
  },
  start_recording({title=""}={}){ return startRecording(str(title,200)); },
  stop_recording(){ return stopRecording(); },
  get_recording(){
    if(rec.active) return {message:"A recording is still running. Say “stop recording” first."};
    const r = targetRecording(); if(!r) return {message:"There are no recordings yet."};
    let total = 0; const lines = [];
    for(const l of r.transcript){ const s=`[${fmt(l.start)}] ${l.text}`; total+=s.length; if(total>12000){ lines.push("(Transcript cut short.)"); break; } lines.push(s); }
    const clips = [...r.clips].sort((a,b)=>a.start-b.start).map(c=>`${fmt(c.start)} to ${fmt(c.end)}: ${c.note || "no note"}`);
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

const AMOUNT = "(?:by )?(?:(\\d+|a|an|one|half a) ?(seconds?|secs?|s|minutes?|mins?)?)?";
function amount(n, unit, d){
  if(!n) return d;
  const v = n==="half a" ? .5 : /^(a|an|one)$/.test(n) ? 1 : +n;
  return Math.round(v * (/^m/.test(unit||"") || (/^(a|an|one|half a)$/.test(n) && !unit) ? 60 : 1));
}
const cleanNote = s => { s = s.trim().replace(/^(because|since|and|so)\s+/i,""); return s ? s[0].toUpperCase()+s.slice(1) : ""; };
function handleCommand(raw, at){
  const text = raw.trim(), t = text.toLowerCase().replace(/[.!?]+$/,"").trim(); let m;
  if(m = text.match(/^(?:next step|note|add (?:a )?note)(?: that)?[:,]?\s+(.+)$/i)) return Marker.add_note({text:cleanNote(m[1]), at});
  if(m = t.match(/^save the last (\d+) ?(seconds?|minutes?)?$/)) return Marker.save_moment({at, seconds:amount(m[1],m[2],30)});
  if(m = text.match(/^(?:save|bookmark|mark|clip|keep) (?:that|this|it)(?: (?:moment|part|bit))?(?:[\s,.:;!-]+(.*))?$/i)) return Marker.save_moment({at, note:cleanNote(m[1]||"")});
  if(m = t.match(new RegExp("^(?:rewind|go back|back|jump back|back up)\\s*"+AMOUNT+"$"))) return Marker.rewind({seconds:amount(m[1],m[2],30)});
  if(m = t.match(new RegExp("^(?:skip|skip ahead|skip forward|fast forward|forward|go forward|jump ahead)\\s*"+AMOUNT+"$"))) return Marker.skip_forward({seconds:amount(m[1],m[2],30)});
  if(/^(what.*(saved|bookmark|notes)|review (my )?(notes|bookmarks)|list (my )?(notes|moments|bookmarks|clips)|read (back )?my notes)$/.test(t)) return Marker.list_moments();
  if(m = t.match(/^(?:recommend|suggest)(?: me)?(?: (?:a |an |some )?(?:podcasts?|shows?|episodes?|something))?(?: (?:about|on|for|like))?\s*(.*)$/)) return Marker.find_podcasts({query:m[1]});
  if(m = t.match(/^(?:find|search(?: for)?|show me|browse)(?: (?:podcasts?|shows?))?(?: (?:about|on))?\s+(.+?)(?: podcasts?| shows?)?$/)) return Marker.find_podcasts({query:m[1]});
  if(/^((which|what) episodes?\b.*|list (the )?episodes)$/.test(t)) return Marker.list_episodes();
  if(/^start (a )?recording$/.test(t)) return Marker.start_recording();
  if(/^stop (the )?recording$/.test(t)) return Marker.stop_recording();
  if(/^(play|resume|go|continue|keep going|unpause|play it)$/.test(t)) return Marker.resume_episode();
  if(/^(pause|stop|wait|hold on|pause it)$/.test(t)) return Marker.pause_episode();
  if(m = text.match(/^(?:play|put on|listen to|open)\s+(.+)$/i)) return Marker.play_podcast({query:m[1]});
  /* Anything else is a spoken note, timed from when you started speaking. */
  if(rec.active || epOpened) return Marker.save_moment({at, note:cleanNote(text)});
  return {message:"Say “play” and a show's name, or “recommend something about” a topic."};
}
let toastTimer = null;
function say(msg, items){
  const c=$("card"); c.replaceChildren(el("div",{textContent:msg}));
  if(items) items.forEach(i=>c.append(el("div",{className:"time",textContent:i})));
  clearTimeout(toastTimer); toastTimer = setTimeout(()=>c.replaceChildren(), items ? 12000 : 6000);
}

/* Views */
function showView(name){
  view = name;
  ["podcasts","notes","record"].forEach(v=>$("view-"+v).hidden = v!==name);
  document.querySelectorAll(".tabs a").forEach(a=>{ if(a.dataset.view===name) a.setAttribute("aria-current","page"); else a.removeAttribute("aria-current"); });
  if(name==="podcasts") setSub(podSub);
  if(name==="notes") renderNotes();
  if(name==="record" && !rec.active && !openRecId) closeRecording();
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
  history.replaceState(null,"","#podcasts"); setSub(backTo); renderDock();
}

/* Rendering: episode */
function changed(){ store(); renderMoments(); renderMarks(); if(!$("exportBox").hidden) renderExport(); }
function renderMarks(){
  const d = ep.duration, sorted = [...moments].sort((a,b)=>a.start-b.start);
  $("ranges").replaceChildren(...(d?moments:[]).map(m=>{ const r=el("div",{className:"range"}); r.style.left=(m.start/d*100)+"%"; r.style.width=((m.end-m.start)/d*100)+"%"; return r; }));
  $("pins").replaceChildren(...(d?sorted:[]).map((m,i)=>{ const b=el("button",{type:"button",className:"pin",textContent:String(i+1),title:`${fmt(m.start)} ${m.note||""}`.trim()});
    b.style.left=(m.start/d*100)+"%"; b.setAttribute("aria-label",`Bookmark ${i+1} at ${fmt(m.start)}`); b.onclick=()=>playFrom(m); return b; }));
  $("transcript").querySelectorAll(".line").forEach((r,i)=>{ const l=ep.lines[i]; r.classList.toggle("saved", moments.some(m=>l.end>m.start && l.start<m.end)); });
}
function renderEpisode(){
  const sp=!!ep.spotify;
  document.body.classList.toggle("spotify", sp);
  $("spotifyBox").hidden=!sp; $("excerptOption").hidden=sp||!ep.lines.length;
  document.querySelector(".progress").hidden=$("pins").hidden=!ep.duration;
  $("epTitle").textContent = epName(); $("showName").textContent=ep.show||"";
  $("epTag").textContent = epOpened || ep.kind!=="sample" ? "Now playing" : "";
  $("epArt").replaceChildren(artEl(ep.art, ep.show||epName(), "cover"));
  const link=$("epLink"); link.setAttribute("aria-label", sp ? "Open in Spotify" : "Listen on Apple Podcasts"); link.title = link.getAttribute("aria-label");
  link.hidden = !["apple","spotify"].includes(ep.kind) || !safeUrl(ep.link); if(!link.hidden) link.href=ep.link;
  const day = ep.date && new Date(/^\d{4}-\d{2}-\d{2}$/.test(ep.date) ? ep.date+"T12:00:00" : ep.date);
  const facts = [KIND[ep.kind], day && !isNaN(day) && day.toLocaleDateString(undefined,{year:"numeric",month:"long",day:"numeric"}), ep.duration && fmt(ep.duration), ep.genre].filter(Boolean).join(" · ");
  $("epFacts").textContent = facts; $("epFacts").hidden = !facts;
  $("epAbout").hidden = !ep.description; $("epDesc").textContent = ep.description||"";
  if(ep.kind!=="apple") $("txStatus").textContent = "";
  $("txBox").hidden = !ep.lines.length && ep.kind!=="apple";
  $("dur").textContent=fmt(ep.duration); $("seek").max=Math.floor(ep.duration);
  nowIdx=-2;
  if(ep.lines.length) $("transcript").replaceChildren(...ep.lines.map(l=>{
    const b=el("button",{className:"line",type:"button"}, el("span",{className:"t time",textContent:fmt(l.start)}), el("span",{}, el("span",{className:"s",textContent:l.text})));
    b.onclick=()=>{ clipEnd=null; seekTo(l.start); }; return b; }));
  else $("transcript").replaceChildren(el("div",{className:"empty",textContent:"No transcript for this episode."}));
  let hue = 0; for(const ch of (ep.show||epName())) hue = (hue*31 + ch.charCodeAt(0)) % 360;
  document.querySelector(".hero").style.setProperty("--hero", `hsl(${hue} 35% 28%)`);
  renderMore(); renderReview(); renderDock();
}
/* The show's other episodes, like a playlist under the player. */
let currentEps = null;
function renderMore(){
  const list = currentEps && currentEps.show===ep.show ? currentEps.items : [];
  $("moreBox").hidden = list.length < 2;
  $("moreTitle").textContent = `More from ${ep.show}`;
  $("moreEps").replaceChildren(...list.slice(0,20).map((x,i)=>{
    const li = el("li",{className: x.title===epName() ? "current" : ""},
      el("span",{className:"n",textContent:String(i+1)}), artEl(x.art, x.title, "thumb"),
      el("div",{}, el("strong",{textContent:x.title}), el("span",{className:"sub time",textContent:[x.when, x.length].filter(Boolean).join(" · ")})),
      el("span",{className:"sub time",textContent:""}));
    li.onclick = () => x.play(); li.tabIndex = 0; li.onkeydown = e => { if(e.key==="Enter") x.play(); };
    li.setAttribute("aria-label", `Play ${x.title}`); return li;
  }));
}
const btn = (label,fn,cls="small") => el("button",{type:"button",className:cls,textContent:label,onclick:fn});
const ICONS = {
  play:'<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>',
  edit:'<path d="M4 20h4L19 9l-4-4L4 16z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
  trash:'<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>',
};
function iconBtn(name, label, fn){
  const b = el("button",{type:"button",className:"icon-btn",onclick:fn,title:label});
  b.setAttribute("aria-label", label);
  b.innerHTML = `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;   /* fixed markup, no data */
  return b;
}
function setPlayIcon(b, on){ b.classList.toggle("is-playing", on); b.setAttribute("aria-label", on ? "Pause" : "Play"); }
function setScrub(input, value, max){
  input.max = Math.max(0, Math.floor(max||0));
  if(document.activeElement!==input || !input.matches(":active")) input.value = Math.floor(value||0);
  input.style.setProperty("--pct", (max ? Math.min(100, value/max*100) : 0) + "%");
}
function editNote(m, li){
  const box = el("textarea",{value:m.note||"",rows:3}); box.setAttribute("aria-label","Edit note");
  li.querySelector(".note").replaceWith(el("div",{className:"edit"}, box, btn("Save",()=>{ m.note=box.value.trim(); changed(); },"small primary")));
  box.focus();
}
function renderMoments(){
  $("count").textContent = plural(moments.length,"bookmark");
  const list = [...moments].sort((a,b)=>a.start-b.start).map(m=>{
    const said = ep.lines.length ? excerpt(m) : "";
    return el("li",{className:"moment mark"+(m.id===lastTouched?" last":"")},
      el("button",{type:"button",className:"stamp time",textContent:fmt(m.start),onclick:()=>playFrom(m),title:"Play from here"}),
      el("div",{className:"mark-body"},
        el("p",{className:"note"+(m.note?"":" muted"),textContent:m.note||"No note yet. Say what you thought right after “save that”."}),
        el("div",{className:"sub time",textContent:`${fmt(m.start)} to ${fmt(m.end)}${m.example?" · example":""}`}),
        ...(said?[el("details",{}, el("summary",{textContent:"What was said"}), el("blockquote",{textContent:said}))]:[])),
      el("div",{className:"mark-actions"},
        iconBtn("play","Play from here",()=>playFrom(m)),
        iconBtn("edit","Edit",e=>editNote(m, e.currentTarget.closest("li"))),
        iconBtn("trash","Delete",()=>{ undo=m; moments=moments.filter(x=>x!==m); if(lastTouched===m.id) lastTouched=null; changed(); say("Bookmark deleted."); $("card").append(btn("Undo",()=>{ if(undo){ moments.push(undo); lastTouched=undo.id; undo=null; changed(); say("Bookmark restored."); }})); })));
  });
  $("moments").replaceChildren(...(list.length?list:[el("li",{className:"mark empty",textContent:"No bookmarks yet. Press the mic and say “save that” with what you think."})]));
  renderReview();
}
function renderExport(){
  const out = [`# ${epName()}`, ...(ep.show?[`Show: ${ep.show}`]:[])]; if(ep.link) out.push(`Episode: ${ep.link}`);
  [...moments].sort((a,b)=>a.start-b.start).forEach((m,i)=>{
    out.push("",`## ${i+1}. ${fmt(m.start)} to ${fmt(m.end)}`, m.note || "_No note._");
    if($("withExcerpts").checked && !ep.spotify && excerpt(m)) out.push("",`> ${excerpt(m)}`);
  });
  $("exportText").value=out.join("\n");
}

/* Opening episodes */
function openEpisode(next, fallback, {quiet=false}={}){
  setPlaying(false); clipEnd=null; heardAt=null; dropPlayer(); ep=next;
  if(!next.spotify) pos=0;
  restore(fallback); renderEpisode(); renderMoments(); renderMarks(); if(next.spotify) pos=0; else setPos(next.sample?190:0);
  $("loader").hidden=true; $("exportBox").hidden=true;
  if(quiet) return;
  epOpened=true; indexEpisode(); writeJSON("marker:last", ep.id);
  history.replaceState(null,"", next.spotify ? "#spotify="+next.spotify : "#podcasts");
  podSub="episode"; showView("podcasts"); window.scrollTo(0,0); renderDock();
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
  if(meta.kind==="spotify" && meta.spotify) return openSpotify(meta.spotify, {title:meta.title, show:meta.show, art:meta.art, description:meta.description, date:meta.date, duration:meta.duration});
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
function dropPlayer(){ openToken++; stopFollow(); try{ controller?.destroy(); }catch(e){} controller=null; known=false; embedPaused=true; $("spotifyHost").replaceChildren(); }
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
    $("posStatus").textContent="MRKR can't read the position from this player, so bookmarks won't work here. Reload to try again."; return;
  }
  if(token!==openToken) return;
  $("posStatus").textContent="Press play in the Spotify player so MRKR can see where you are.";
  api.createController(slot, {uri:"spotify:episode:"+id, width:"100%", height:232}, made=>{
    if(token!==openToken){ made.destroy(); return; }
    controller=made;
    if(pendingPlay){ pendingPlay=false; try{ made.play(); }catch(e){} }
    /* Read only: where the player is. */
    made.addListener("playback_update", e=>{
      const {position, duration, isPaused} = e.data || {};
      if(token!==openToken || !(duration>0) || !isFinite(position)) return;
      embedPaused = !!isPaused;
      if(!known && !(position>0)) return;
      known=true; pos=position/1000;
      if(ep.duration!==duration/1000) setDuration(duration/1000);
      const text=`MRKR sees you at ${fmt(pos)}.`; if($("posStatus").textContent!==text) $("posStatus").textContent=text;
          renderDock();
    });
  });
}
function jumpSpotify(m){
  lastTouched=m.id;
  if(follow){ followControl("seek", m.start).then(ok=>{ if(ok && !follow?.playing) followControl("play"); }); return; }
  if(!controller){ say(`MRKR can't move this player. Drag it to ${fmt(m.start)}.`); return; }
  controller.resume(); controller.seek(Math.floor(m.start));
}
function openSpotify(id, meta={}, followApp=false){
  setPlaying(false); hasAudio=false; audio.pause();
  openEpisode({id:"spotify:"+id, kind:"spotify", spotify:id, label:"", title:meta.title||"", show:meta.show||"", art:safeUrl(meta.art),
    description:meta.description||"", date:meta.date||"", duration:meta.duration||0, lines:[], link:"https://open.spotify.com/episode/"+id}, []);
  if(followApp && spTok) startFollow(); else showSpotifyPlayer(id);
  if(!meta.title || !meta.art) fillSpotifyMeta(ep);
}
/* Title and cover art: from the Web API when connected, otherwise Spotify's public oEmbed. */
async function fillSpotifyMeta(target){
  try{
    let info;
    if(spTok){
      const e = await sp(`/episodes/${target.spotify}?market=from_token`);
      info = {title:e.name, show:e.show?.name, art:spArt(e.images)||spArt(e.show?.images), description:e.description, date:e.release_date, duration:(e.duration_ms||0)/1000};
    } else {
      const r = await fetch("https://open.spotify.com/oembed?url="+encodeURIComponent(target.link));
      if(!r.ok) return; const d = await r.json(); info = {title:d.title, art:safeUrl(d.thumbnail_url)};
    }
    if(ep!==target) return;
    for(const [k,v] of Object.entries(info)) if(v && !target[k]) target[k]=v;
    renderEpisode(); if(target.duration && !$("dur").textContent.match(/[1-9]/)) setDuration(target.duration);
    if(epOpened) indexEpisode(); renderDock();
  }catch(e){}
}

/* Follow mode: you listen in the Spotify app; MRKR reads where you are and can pause, play and skip back. */
function startFollow(){
  stopFollow(); document.body.classList.add("follow");
  $("spotifyHost").replaceChildren();
  $("posStatus").textContent = "Checking your Spotify…";
  follow = {base:0, at:performance.now(), playing:false};
  follow.poll = setInterval(pollFollow, 3000); follow.tick = setInterval(followTick, 250); pollFollow();
}
function stopFollow(){ document.body.classList.remove("follow"); if(follow){ clearInterval(follow.poll); clearInterval(follow.tick); follow=null; } }
async function pollFollow(){
  const f = follow; if(!f) return;
  let d;
  try{ d = await sp("/me/player?additional_types=episode"); }
  catch(e){ if(follow===f) $("posStatus").textContent = spTok ? "MRKR couldn't reach your Spotify." : "Spotify signed out. Connect again to follow along."; return; }
  if(follow!==f) return;
  if(!d?.item || d.item.id!==ep.spotify){
    known=false; f.playing=false;
    $("posStatus").textContent = d?.item ? "Your Spotify is playing something else now." : "Nothing is playing on your Spotify. Press play there.";
    renderDock(); return;
  }
  f.base = (d.progress_ms||0)/1000; f.at = performance.now(); f.playing = !!d.is_playing; known = true;
  if(d.item.duration_ms && ep.duration!==d.item.duration_ms/1000) setDuration(d.item.duration_ms/1000);
  followTick();
}
function followTick(){
  const f = follow; if(!f || !known) return;
  pos = f.base + (f.playing ? (performance.now()-f.at)/1000 : 0); if(ep.duration) pos = Math.min(pos, ep.duration);
  const text = `MRKR sees you at ${fmt(pos)} in your Spotify app.`; if($("posStatus").textContent!==text) $("posStatus").textContent = text;
  renderDock();
}
async function followControl(action, seconds){
  const f = follow; if(!f) return false;
  try{
    if(action==="pause"){ await sp("/me/player/pause",{method:"PUT"}); f.base=pos; f.at=performance.now(); f.playing=false; }
    if(action==="play"){ await sp("/me/player/play",{method:"PUT"}); f.base=pos; f.at=performance.now(); f.playing=true; }
    if(action==="seek"){ await sp(`/me/player/seek?position_ms=${Math.round(seconds*1000)}`,{method:"PUT"}); f.base=seconds; f.at=performance.now(); }
    renderDock(); return true;
  }catch(e){ say(e.status===403 ? "Spotify only lets Premium accounts pause or skip from other apps." : "Your Spotify didn't respond. Is it still open?"); return false; }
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
function card(art, title, by, src, onclick, play){
  const b = el("button",{type:"button",className:"card"}, artEl(art, title, ""),
    el("span",{className:"cap"}, el("strong",{textContent:title||"Untitled show"}), el("span",{className:"sub",textContent:by||""}), ...(src?[el("span",{className:"src",textContent:src})]:[])));
  b.onclick = onclick; b.dataset.name = title||""; b._play = play; return b;
}
const showCard = (s, src) => card(artOf(s), s.collectionName, s.artistName, src, () => { backTo="show"; openShow(s); }, () => playAppleShow(s));
$("searchForm").onsubmit = async e => {
  e.preventDefault();
  const term = $("searchInput").value.trim(); if(!term) return showLibrary();
  if(/^(https?:|spotify:)/i.test(term)){   /* a pasted link */
    const show = term.match(/open\.spotify\.com\/(?:intl-[A-Za-z-]+\/)?show\/([A-Za-z0-9]{22})/);
    if(show && spTok){ $("searchStatus").textContent=""; return openSpotifyShowById(show[1]); }
    const r = parseSpotifyLink(term); $("searchStatus").textContent = r.error || "";
    if(r.id){ $("searchInput").value=""; backTo="browse"; openSpotify(r.id); say("Episode opened."); }
    return;
  }
  await searchCatalog(term);
};
async function searchCatalog(term, title){
  $("searchStatus").textContent = spTok ? "Searching Spotify and Apple Podcasts…" : "Searching Apple Podcasts…";
  if(view!=="podcasts" || podSub!=="browse"){ podSub="browse"; showView("podcasts"); history.replaceState(null,"","#podcasts"); }
  $("library").hidden = true; $("results").hidden = false; $("resultsTitle").textContent = title || `Results for “${term}”`;
  $("spResultsBox").hidden = !spTok; $("spShows").replaceChildren(); $("shows").replaceChildren();
  const apple = jsonp(`https://itunes.apple.com/search?media=podcast&entity=podcast&limit=24&term=${encodeURIComponent(term)}`)
    .then(d => (d.results||[]).filter(r=>r.collectionId)).catch(()=>null);
  const spot = spTok ? sp(`/search?type=show&market=from_token&limit=24&q=${encodeURIComponent(term)}`).then(d=>(d.shows?.items||[]).filter(Boolean)).catch(()=>null) : Promise.resolve([]);
  const [ap, sps] = await Promise.all([apple, spot]);
  if(ap) $("shows").replaceChildren(...ap.map(s=>showCard(s)));
  else $("shows").replaceChildren(el("p",{className:"empty",textContent:"Apple's podcast directory didn't answer. Try again."}));
  if(spTok){ if(sps) $("spShows").replaceChildren(...sps.map(spShowCard)); else $("spShows").replaceChildren(el("p",{className:"empty",textContent:"Spotify didn't answer. Try again, or reconnect Spotify."})); }
  const n = (ap?.length||0) + (sps?.length||0);
  $("searchStatus").textContent = !ap && !sps ? "Search didn't work. Check your connection and try again."
    : n ? (spTok ? `${plural(n,"show")} found. Pick one to see its episodes.` : `${plural(ap.length,"show")} from Apple Podcasts. Pick one to see its episodes.`)
    : "No shows found. Try other words.";
  return {apple: ap||[], spotify: sps||[]};
}

/* Voice: "play X". Looks at what's on screen first, then searches the catalogs. */
const words = s => (s||"").toLowerCase().normalize("NFKD").replace(/[^a-z0-9 ]+/g," ").split(/\s+/).filter(w=>w && !["the","a","an","podcast","show","episode","with","and"].includes(w));
function matchScore(query, name){
  const q = words(query), n = words(name); if(!q.length || !n.length) return 0;
  if(n.join(" ")===q.join(" ")) return 2;
  const hit = q.filter(w => n.some(x => x===w || (w.length>3 && x.startsWith(w)))).length / q.length;
  return hit - Math.max(0, n.length-q.length)*0.02;
}
function bestMatch(query, list, nameOf){
  let best = null, top = 0;
  for(const x of list){ const s = matchScore(query, nameOf(x)); if(s>top){ top=s; best=x; } }
  return top >= 0.6 ? best : null;
}
async function playByName(query){
  query = query.replace(/\s+(podcast|show|episode)$/i,"").replace(/^(the (podcast|show|episode)\s+)/i,"").trim();
  if(!query) return {message:"Say what to play, such as “play Hard Fork”."};
  const onScreen = [...document.querySelectorAll("[data-name]")].filter(e => e._play && e.offsetParent!==null);
  const hit = bestMatch(query, onScreen, e => e.dataset.name);
  if(hit) return hit._play();
  const found = await searchCatalog(query);
  const all = [...found.spotify.map(s=>({name:s.name, play:()=>playSpotifyShow(s)})), ...found.apple.map(s=>({name:s.collectionName, play:()=>playAppleShow(s)}))];
  const best = bestMatch(query, all, x => x.name) || all[0];
  if(!best) return {message:`MRKR couldn't find “${query}”. Try another name.`};
  return best.play();
}
async function playApple(d){
  if(!d.audioUrl) return {message:`“${d.title}” has no audio file MRKR can play.`};
  openAppleEpisode(d); setPlaying(true);
  return {message:`Playing “${d.title}” from ${d.show}.`};
}
async function playAppleShow(s){
  backTo="show"; const eps = await openShow(s); const first = (eps||[]).find(e=>e.audioUrl);
  return first ? playApple(first) : {message:`MRKR couldn't find a playable episode of ${s.collectionName}.`};
}
async function playSpotifyShow(s){
  backTo="show"; const eps = await openSpotifyShow(s); const e = eps?.[0];
  if(!e) return {message:`MRKR couldn't load episodes of ${s.name}.`};
  return playSpotifyEpisode(e.id, {title:e.name, show:s.name, art:spArt(e.images)||spArt(s.images), description:e.description||"", date:e.release_date||"", duration:(e.duration_ms||0)/1000});
}
async function playSpotifyEpisode(id, meta={}){
  if(spTok){   /* play it in your Spotify app and follow along */
    try{ await sp("/me/player/play",{method:"PUT", body:{uris:["spotify:episode:"+id]}}); openSpotify(id, meta, true); return {message:`Playing “${meta.title||"the episode"}” in your Spotify app.`}; }
    catch(e){ /* no active Spotify app: use the player on the page */ }
  }
  pendingPlay = true; openSpotify(id, meta);
  return {message:`Opening “${meta.title||"the episode"}” in Spotify's player. If it doesn't start, press its play button once.`};
}
async function playSaved(id, m){
  backTo="browse";
  if(m.kind==="spotify" && m.spotify) return playSpotifyEpisode(m.spotify, m);
  reopen(id, m); setPlaying(true); return {message:`Playing “${m.title}”.`};
}

/* Browse and recommend: shows results on screen and hands VoiceOS a list to recommend from. */
function recommendTerm(){
  const genres = Object.values(readJSON("marker:index",{})).map(m=>m.genre).filter(Boolean);
  const count = {}; genres.forEach(g=>count[g]=(count[g]||0)+1);
  return Object.entries(count).sort((a,b)=>b[1]-a[1])[0]?.[0] || "";
}
async function findPodcasts(query){
  const term = query || recommendTerm() || "top podcasts";
  const found = await searchCatalog(term, query ? `Podcasts about “${query}”` : `Recommended for you: ${term}`);
  const items = [...found.spotify.slice(0,6).map(s=>`${s.name}, by ${s.publisher} (Spotify)${s.description?": "+s.description.slice(0,120):""}`),
                 ...found.apple.slice(0,8).map(s=>`${s.collectionName}, by ${s.artistName} (Apple Podcasts${s.primaryGenreName?", "+s.primaryGenreName:""})`)];
  if(!items.length) return {message:`No podcasts found for “${term}”.`};
  return {message:`Showing ${plural(items.length,"podcast")} for “${term}”. Say “play” and a name to start one.`, items};
}
$("searchInput").addEventListener("search", () => { if(!$("searchInput").value.trim()) showLibrary(); });
$("clearSearch").onclick = () => { $("searchInput").value = ""; showLibrary(); };
function showLibrary(){ $("results").hidden = true; $("library").hidden = false; $("searchStatus").textContent = ""; }

async function openShow(s){
  currentShow = s; setSub("show"); window.scrollTo(0,0);
  $("showArt").replaceChildren(artEl(artOf(s), s.collectionName, "big"));
  $("showTitle").textContent = s.collectionName||"Untitled show";
  $("showBy").textContent = [s.artistName, s.primaryGenreName].filter(Boolean).join(", ");
  const link=$("showLink"); link.textContent="Listen on Apple Podcasts"; link.hidden=!safeUrl(s.collectionViewUrl); if(!link.hidden) link.href=s.collectionViewUrl;
  $("episodes").replaceChildren(el("p",{className:"sub",textContent:"Loading episodes…"}));
  const token = ++showToken;
  try{
    const d = await jsonp(`https://itunes.apple.com/lookup?id=${encodeURIComponent(s.collectionId)}&media=podcast&entity=podcastEpisode&limit=50`);
    if(token!==showToken) return;
    const col = (d.results||[]).find(r=>r.kind==="podcast");
    if(col){ s.feedUrl ||= col.feedUrl; s.primaryGenreName ||= col.primaryGenreName; s.artistName ||= col.artistName; s.collectionViewUrl ||= col.collectionViewUrl;
      $("showBy").textContent = [s.artistName, s.primaryGenreName].filter(Boolean).join(", ");
      const l=$("showLink"); l.hidden=!safeUrl(s.collectionViewUrl); if(!l.hidden) l.href=s.collectionViewUrl; }
    const eps = (d.results||[]).filter(r=>r.wrapperType==="podcastEpisode" || r.kind==="podcast-episode");
    $("episodes").replaceChildren(...(eps.length ? eps.map(r=>episodeRow(r,s)) : [el("p",{className:"empty",textContent:"Apple didn't list any episodes for this show."})]));
    const data = eps.map(r=>appleEpData(r,s));
    currentEps = {show:s.collectionName||"", items:data.map(d=>({title:d.title, art:d.art, when:d.date?new Date(d.date).toLocaleDateString(undefined,{month:"short",day:"numeric"}):"", length:d.duration?fmt(d.duration):"", play:()=>{ backTo="show"; playApple(d); }}))};
    return data;
  }catch(err){ if(token===showToken) $("episodes").replaceChildren(el("p",{className:"empty",textContent:"Episodes didn't load. Go back and try again."})); return []; }
}
function appleEpData(r, s){
  return {id:"apple:"+r.trackId, title:r.trackName||"Untitled episode", show:s.collectionName||"", art:artOf(r)||artOf(s), link:safeUrl(r.trackViewUrl)||safeUrl(s.collectionViewUrl),
    audioUrl:safeUrl(r.episodeUrl), duration:(r.trackTimeMillis||0)/1000, feedUrl:safeUrl(r.feedUrl)||safeUrl(s.feedUrl), guid:r.episodeGuid||"",
    description:r.description||r.shortDescription||"", date:r.releaseDate||"", genre:s.primaryGenreName||""};
}
function episodeRow(r, s){
  const d = appleEpData(r, s);
  const date = d.date ? new Date(d.date).toLocaleDateString(undefined,{year:"numeric",month:"short",day:"numeric"}) : "";
  const open = btn(d.audioUrl?"Open":"No audio", ()=>{ backTo="show"; openAppleEpisode(d); }, "");
  open.disabled = !d.audioUrl; open.setAttribute("aria-label", `Open ${d.title}`);
  const row = el("div",{className:"ep-row"}, artEl(d.art, d.title, "thumb"),
    el("div",{}, el("strong",{textContent:d.title}), el("div",{className:"sub time",textContent:[date, d.duration?fmt(d.duration):""].filter(Boolean).join(", ")}), el("p",{textContent:d.description})),
    open);
  Object.assign(row.dataset, {name:d.title, when:date, about:d.description.slice(0,140)});
  row._play = () => { backTo="show"; return playApple(d); };
  return row;
}
function renderRecent(){
  const idx = readJSON("marker:index",{});
  const items = Object.entries(idx).filter(([,m])=>m.kind!=="file").sort((a,b)=>b[1].updated-a[1].updated).slice(0,10);
  $("recentBox").hidden = !items.length;
  $("recent").replaceChildren(...items.map(([id,m])=>{
    const b = card(m.art, m.title, KIND[m.kind]||"", "", () => { backTo="browse"; reopen(id,m); }, () => playSaved(id,m));
    return b;
  }));
}

/* Library: your Spotify shows, Apple's top chart and a few categories, each a row of cover art. */
const GENRES = ["Business","Technology","News","Comedy","True crime","Health","Science","History","Sports","Society & Culture","Education","Arts"];
const region = () => ((navigator.language||"").split("-")[1]||"ca").toLowerCase();
async function cached(key, ms, fn){
  try{ const c = JSON.parse(sessionStorage.getItem("mrkr:"+key)); if(c && Date.now()-c.at < ms) return c.data; }catch(e){}
  const data = await fn();
  try{ sessionStorage.setItem("mrkr:"+key, JSON.stringify({at:Date.now(), data})); }catch(e){}
  return data;
}
function libRow(id, title){
  let s = $(id);
  if(!s){ s = el("section",{id, className:"lib-row"}, el("h2",{textContent:title}), el("div",{className:"strip"}, el("p",{className:"empty",textContent:"Loading…"}))); $("rows").append(s); }
  return s;
}
const fillRow = (s, cards, empty) => s.querySelector(".strip").replaceChildren(...(cards.length ? cards : [el("p",{className:"empty",textContent:empty})]));
let libraryLoaded = false;
function loadLibrary(){
  if(libraryLoaded) return; libraryLoaded = true;
  const top = libRow("row-top", "Top podcasts");
  cached("top-"+region(), 36e5, async () => {
    const d = JSON.parse(await fetchText(`https://rss.applemarketingtools.com/api/v2/${region()}/podcasts/top/25/podcasts.json`));
    return (d.feed?.results||[]).map(r=>({collectionId:r.id, collectionName:r.name, artistName:r.artistName, artworkUrl600:(r.artworkUrl100||"").replace(/\d+x\d+bb/,"600x600bb"), collectionViewUrl:r.url}));
  }).then(list => fillRow(top, list.map(s=>showCard(s)), "No chart right now."))
    .catch(() => {   /* Apple's chart blocks websites: show popular shows from a few categories instead */
      top.remove();
      for(const g of ["Business","Technology","News"]){
        const row = libRow("row-pop-"+g.toLowerCase(), "Popular in "+g);
        cached("genre-"+g, 36e5, () => jsonp(`https://itunes.apple.com/search?media=podcast&entity=podcast&limit=15&term=${encodeURIComponent(g)}`).then(d=>(d.results||[]).filter(r=>r.collectionId)))
          .then(list => fillRow(row, list.map(x=>showCard(x)), "Nothing found.")).catch(() => row.remove());
      }
    });
  const rt = recommendTerm();
  if(rt){
    const row = libRow("row-recommended", "Recommended for you");
    const seen = new Set(Object.values(readJSON("marker:index",{})).map(m=>m.show));
    cached("genre-"+rt, 36e5, () => jsonp(`https://itunes.apple.com/search?media=podcast&entity=podcast&limit=15&term=${encodeURIComponent(rt)}`).then(d=>(d.results||[]).filter(r=>r.collectionId)))
      .then(list => fillRow(row, list.filter(s=>!seen.has(s.collectionName)).map(s=>showCard(s)), "Nothing to suggest yet.")).catch(() => row.remove());
  }
  $("cats").replaceChildren(...GENRES.map(g => btn(g, () => { $("searchInput").value = g; searchCatalog(g, g); }, "chip")));
}
function loadSpotifyRow(){
  const row = libRow("row-spotify", "Your shows on Spotify"); $("rows").prepend(row);
  sp("/me/shows?limit=50").then(d => fillRow(row, (d?.items||[]).map(i=>i.show).filter(Boolean).map(spShowCard), "No saved shows on Spotify yet. Search to find some."))
    .catch(() => fillRow(row, [], "Spotify didn't answer. Try reconnecting."));
}

/* Spotify Web API, signed in with PKCE (no secret needed). Paste the Client ID from developer.spotify.com/dashboard. */
const SPOTIFY_CLIENT_ID = "";
const SP_SCOPES = "user-read-playback-state user-modify-playback-state user-read-currently-playing user-read-playback-position user-library-read";
const redirectUri = () => location.origin + location.pathname;
const spClientId = () => SPOTIFY_CLIENT_ID || readJSON("mrkr:spClientId", "");
let spTok = readJSON("mrkr:spToken", null), spNotice = "";
const spArt = imgs => safeUrl((imgs||[]).find(i=>i.width && i.width<=640 && i.width>=200)?.url) || safeUrl(imgs?.[0]?.url);
const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
async function spLogin(){
  if(!spClientId()){ $("spotifySetup").hidden = false; $("spRedirect").textContent = redirectUri(); $("spClientId").focus(); return; }
  if(!window.crypto?.subtle){ say("Spotify sign-in needs a secure page (https or 127.0.0.1)."); return; }
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48))), state = b64url(crypto.getRandomValues(new Uint8Array(16)));
  writeJSON("mrkr:spAuth", {verifier, state, hash: location.hash});
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  location.assign("https://accounts.spotify.com/authorize?" + new URLSearchParams({response_type:"code", client_id:spClientId(), scope:SP_SCOPES,
    redirect_uri:redirectUri(), code_challenge_method:"S256", code_challenge:challenge, state}));
}
async function spGetToken(body){
  const r = await fetch("https://accounts.spotify.com/api/token", {method:"POST", headers:{"Content-Type":"application/x-www-form-urlencoded"},
    body:new URLSearchParams({client_id:spClientId(), ...body})});
  if(!r.ok) throw new Error("token "+r.status);
  const d = await r.json();
  spTok = {access:d.access_token, refresh:d.refresh_token || spTok?.refresh, exp:Date.now() + ((d.expires_in||3600)-60)*1000};
  writeJSON("mrkr:spToken", spTok);
}
async function spFinishLogin(){
  const q = new URLSearchParams(location.search); if(!q.has("code") && !q.has("error")) return;
  const saved = readJSON("mrkr:spAuth", null); writeJSON("mrkr:spAuth", null);
  history.replaceState(null, "", location.pathname + (saved?.hash || ""));
  if(q.get("error") || !saved || q.get("state")!==saved.state){ spNotice = "Spotify sign-in was cancelled. Try again."; return; }
  try{ await spGetToken({grant_type:"authorization_code", code:q.get("code"), redirect_uri:redirectUri(), code_verifier:saved.verifier}); spNotice = "Spotify connected."; }
  catch(e){ spNotice = "Spotify sign-in didn't finish. Check that the Redirect URI in your Spotify app matches this page."; }
}
async function sp(path, {method="GET", body}={}, retried=false){
  if(!spTok) throw new Error("not connected");
  if(Date.now() > spTok.exp){
    if(!spTok.refresh){ spLogout(); throw new Error("expired"); }
    try{ await spGetToken({grant_type:"refresh_token", refresh_token:spTok.refresh}); }catch(e){ spLogout(); throw new Error("expired"); }
  }
  const r = await fetch("https://api.spotify.com/v1"+path, {method, headers:{Authorization:"Bearer "+spTok.access, ...(body?{"Content-Type":"application/json"}:{})}, body: body ? JSON.stringify(body) : undefined});
  if(r.status===401 && !retried){ spTok.exp = 0; return sp(path, {method, body}, true); }
  if(!r.ok){ const err = new Error("spotify "+r.status); err.status = r.status; throw err; }
  const text = await r.text(); return text ? JSON.parse(text) : null;
}
function spLogout(){ spTok = null; writeJSON("mrkr:spToken", null); stopNowPlaying(); renderSpotifyStatus(); $("row-spotify")?.remove(); }
function renderSpotifyStatus(){
  $("spotifyConnect").hidden = !!spTok;
  $("spotifyStatus").replaceChildren(spTok ? el("div",{}, el("span",{className:"sub",textContent:"Spotify connected. "}), btn("Disconnect", spLogout)) : btn("Connect Spotify", spLogin));
  if(spTok) startNowPlaying();
}
const spShowCard = s => card(spArt(s.images), s.name, s.publisher, "Spotify", () => { backTo="show"; openSpotifyShow(s); }, () => playSpotifyShow(s));
async function openSpotifyShowById(id){ try{ openSpotifyShow(await sp(`/shows/${id}?market=from_token`)); }catch(e){ $("searchStatus").textContent = "That show didn't load from Spotify."; } }
async function openSpotifyShow(s){
  currentShow = s; setSub("show"); window.scrollTo(0,0);
  $("showArt").replaceChildren(artEl(spArt(s.images), s.name, "big"));
  $("showTitle").textContent = s.name || "Untitled show"; $("showBy").textContent = s.publisher || "";
  const link=$("showLink"); link.textContent="Open in Spotify"; link.hidden=!safeUrl(s.external_urls?.spotify); if(!link.hidden) link.href=s.external_urls.spotify;
  $("episodes").replaceChildren(el("p",{className:"sub",textContent:"Loading episodes…"}));
  const token = ++showToken;
  try{
    const d = await sp(`/shows/${s.id}/episodes?market=from_token&limit=50`);
    if(token!==showToken) return;
    const eps = (d?.items||[]).filter(Boolean);
    $("episodes").replaceChildren(...(eps.length ? eps.map(e=>spEpisodeRow(e,s)) : [el("p",{className:"empty",textContent:"Spotify didn't list any episodes for this show."})]));
    currentEps = {show:s.name||"", items:eps.map(e=>({title:e.name, art:spArt(e.images)||spArt(s.images), when:e.release_date?new Date(e.release_date+"T12:00:00").toLocaleDateString(undefined,{month:"short",day:"numeric"}):"", length:e.duration_ms?fmt(e.duration_ms/1000):"",
      play:()=>{ backTo="show"; playSpotifyEpisode(e.id, {title:e.name, show:s.name, art:spArt(e.images)||spArt(s.images), description:e.description||"", date:e.release_date||"", duration:(e.duration_ms||0)/1000}); }}))};
    return eps;
  }catch(err){ if(token===showToken) $("episodes").replaceChildren(el("p",{className:"empty",textContent:"Episodes didn't load from Spotify. Go back and try again."})); return []; }
}
function spEpisodeRow(e, s){
  const date = e.release_date ? new Date(e.release_date+"T12:00:00").toLocaleDateString(undefined,{year:"numeric",month:"short",day:"numeric"}) : "";
  const meta = {title:e.name, show:s.name, art:spArt(e.images)||spArt(s.images), description:e.description||"", date:e.release_date||"", duration:(e.duration_ms||0)/1000};
  const open = btn("Open", () => { backTo="show"; openSpotify(e.id, meta); }, ""); open.setAttribute("aria-label", `Open ${e.name||"episode"}`);
  const row = el("div",{className:"ep-row"}, artEl(meta.art, e.name, "thumb"),
    el("div",{}, el("strong",{textContent:e.name||"Untitled episode"}), el("div",{className:"sub time",textContent:[date, e.duration_ms?fmt(e.duration_ms/1000):""].filter(Boolean).join(", ")}), el("p",{textContent:e.description||""})),
    open);
  Object.assign(row.dataset, {name:e.name||"", when:date, about:(e.description||"").slice(0,140)});
  row._play = () => { backTo="show"; return playSpotifyEpisode(e.id, meta); };
  return row;
}

/* What's playing on your Spotify right now. */
let npTimer = null;
function startNowPlaying(){ if(npTimer) return; pollNowPlaying(); npTimer = setInterval(pollNowPlaying, 10000); }
function stopNowPlaying(){ clearInterval(npTimer); npTimer = null; $("nowPlaying").hidden = true; }
async function pollNowPlaying(){
  if(!spTok || document.hidden) return;
  let d; try{ d = await sp("/me/player?additional_types=episode"); }catch(e){ return; }
  const box = $("nowPlaying"), it = d?.item;
  if(!it){ box.hidden = true; return; }
  box.hidden = false;
  if(d.currently_playing_type!=="episode"){
    box.replaceChildren(artEl(spArt(it.album?.images), it.name, ""), el("div",{}, el("div",{className:"label",textContent:"On your Spotify"}), el("strong",{textContent:it.name||"Music"}), el("div",{className:"sub",textContent:"That's music. Play a podcast in Spotify and it shows up here."})));
    return;
  }
  const meta = {title:it.name, show:it.show?.name||"", art:spArt(it.images)||spArt(it.show?.images), description:it.description||"", date:it.release_date||"", duration:(it.duration_ms||0)/1000};
  const take = btn(ep.spotify===it.id && follow ? "Open notes" : "Take notes on this", () => { backTo="browse"; if(ep.spotify===it.id && follow && epOpened){ podSub="episode"; showView("podcasts"); } else openSpotify(it.id, meta, true); }, "primary");
  box.replaceChildren(artEl(meta.art, it.name, ""),
    el("div",{}, el("div",{className:"label",textContent:d.is_playing ? "Playing now on your Spotify" : "Paused on your Spotify"}), el("strong",{textContent:it.name}),
      el("div",{className:"sub time",textContent:[meta.show, `${fmt((d.progress_ms||0)/1000)} of ${fmt(meta.duration)}`].filter(Boolean).join(", ")})),
    take);
}
document.addEventListener("visibilitychange", () => { if(!document.hidden && spTok) pollNowPlaying(); });
$("spConnectBtn").onclick = spLogin;
$("spSetupClose").onclick = () => { $("spotifySetup").hidden = true; };
$("spSetupForm").onsubmit = e => {
  e.preventDefault(); const id = $("spClientId").value.trim();
  if(!/^[0-9a-f]{32}$/i.test(id)){ say("A Spotify Client ID is 32 letters and numbers. Copy it from your app's settings."); return; }
  writeJSON("mrkr:spClientId", id); spLogin();
};

/* The dock: what MRKR is playing, with a note box that saves at the moment you start typing. */
let npArtKey = null;
function renderDock(){
  const on = epOpened || rec.active;
  const artKey = rec.active ? "rec" : epOpened ? ep.art||epName() : "";
  if(artKey!==npArtKey){ npArtKey = artKey; $("npArt").replaceChildren(...(on ? [artEl(rec.active?"":ep.art, rec.active?"R":(ep.show||epName()), "")] : [])); }
  $("npTitle").textContent = rec.active ? rec.current.title : epOpened ? epName() : "Nothing playing";
  $("npTime").textContent = rec.active ? "Recording · " + fmt(recElapsed()) : epOpened ? (current()===null && ep.spotify ? "Press play in Spotify" : ep.show || "") : "Press the mic and say “play” and a show";
  const playingNow = isPlayingNow();
  setPlayIcon($("npPlay"), playingNow); setPlayIcon($("play"), playingNow);
  $("npPlay").disabled = $("npBack").disabled = $("npFwd").disabled = $("npSeek").disabled = !epOpened || rec.active;
  setScrub($("npSeek"), epOpened && current()!==null ? pos : 0, epOpened ? ep.duration : 0);
  if(ep.spotify && known){ $("pos").textContent = fmt(pos); setScrub($("seek"), pos, ep.duration); }
}
$("npSeek").oninput = e => { seekTo(+e.target.value); };
$("npPlay").onclick = () => { isPlayingNow() ? Marker.pause_episode() : Marker.resume_episode(); renderDock(); };
$("npBack").onclick = () => { const r = Marker.rewind({seconds:30}); if(!/^Moved/.test(r.message)) say(r.message); };
$("npFwd").onclick = () => { const r = Marker.skip_forward({seconds:30}); if(!/^Skipped/.test(r.message)) say(r.message); };

/* Speak: the browser listens for one phrase. With VoiceOS, its voice key does this instead. */
let micOn = false, micRec = null;
$("micBtn").onclick = () => {
  if(micRec){ try{ micRec.stop(); }catch(e){} return; }
  if(!SR){ say("This browser can't listen. Use your VoiceOS key, or “Type instead”."); return; }
  if(rec.active){ say("The recording is using the microphone. Use your VoiceOS key instead."); return; }
  const at = rec.active ? recElapsed() : current();
  const s = new SR(); micRec = s; micOn = true; s.lang = navigator.language || "en-US"; s.interimResults = true; s.continuous = false;
  let heard = "";
  s.onresult = e => { let interim = ""; for(let i=e.resultIndex;i<e.results.length;i++){ const r=e.results[i]; if(r.isFinal) heard += r[0].transcript; else interim += r[0].transcript; }
    const shown = (heard+" "+interim).trim(); say(shown ? "“"+shown+"”" : "Listening…"); };
  s.onerror = e => { if(e.error==="not-allowed" || e.error==="service-not-allowed") say("MRKR needs microphone permission to listen."); };
  s.onend = () => {
    micRec = null; micOn = false; $("micBtn").classList.remove("on"); $("micBtn").setAttribute("aria-pressed","false"); $("micBtn").setAttribute("aria-label","Speak a note or command");
    const text = heard.trim(); if(text){ heardAt = at; send(text); } else renderDock();
  };
  $("micBtn").classList.add("on"); $("micBtn").setAttribute("aria-pressed","true"); $("micBtn").setAttribute("aria-label","Stop listening"); say("Listening…");
  try{ s.start(); }catch(err){ s.onend(); }
};

/* Publisher transcripts: the podcast:transcript tag in the show's own feed. */
let bridgeOn = false;
const BRIDGE_URL = location.protocol==="http:" && ["127.0.0.1","localhost"].includes(location.hostname) ? ""
  : location.protocol==="https:" ? "http://127.0.0.1:4317" : null;
async function fetchText(url){
  try{ const r = await fetch(url); if(r.ok) return await r.text(); }catch(e){}
  if(bridgeOn){
    const r = await fetch(BRIDGE_URL + "/api/fetch",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({url})});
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
function renderNotes(){
  const q = $("noteSearch").value.trim().toLowerCase();
  const groups = gatherNotes().map(g=>({...g, items:g.items.filter(i=>!q || [g.title,g.sub,i.note].join(" ").toLowerCase().includes(q))})).filter(g=>g.items.length);
  $("allNotes").replaceChildren(...(groups.length ? groups.map(g=>{
    const open = g.kind==="recording" ? btn("Open",()=>{ location.hash="#record"; openRecording(g.id); }) : g.kind==="file" ? el("span",{className:"tag",textContent:"Load the file to play"}) : btn("Open",()=>{ backTo="browse"; reopen(g.id,g.meta); });
    return el("article",{className:"panel note-group"},
      el("div",{className:"group-head"}, artEl(g.art, g.title, "thumb"), el("div",{}, el("h3",{textContent:g.title}), el("div",{className:"sub",textContent:[g.sub, KIND[g.kind]].filter(Boolean).join(", ")})), open),
      ...[...g.items].sort((a,b)=>a.start-b.start).map(i=>el("div",{className:"note-row"},
        el("span",{className:"stamp time",textContent:fmt(i.start)}),
        el("div",{textContent:i.note||"No note"}))));
  }) : [el("p",{className:"empty",textContent: q ? "No notes match that search." : "No notes yet. Save a moment in an episode or clip part of a recording."})]));
}
function notesMarkdown(){
  return gatherNotes().map(g=>[`# ${g.title}`, ...(g.sub?[`Show: ${g.sub}`]:[]), ...(g.link?[`Link: ${g.link}`]:[]),
    ...[...g.items].sort((a,b)=>a.start-b.start).flatMap(i=>["",`## ${fmt(i.start)} to ${fmt(i.end)}`, i.note||"_No note._"])].join("\n")).join("\n\n");
}
$("noteSearch").oninput = renderNotes;
$("exportAllBtn").onclick = () => { $("allExportBox").hidden=false; $("allExport").value = notesMarkdown() || "No notes yet."; $("copyAllMsg").textContent=""; };
$("copyAll").onclick = () => copyText($("allExport"), $("copyAllMsg"));
async function copyText(area, msg){
  try{ await navigator.clipboard.writeText(area.value); msg.textContent="Copied."; }
  catch(e){ area.select(); msg.textContent="Press Ctrl+C or Command+C to copy the selected text."; }
}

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
  recTimer = setInterval(()=>{ renderRecLive(); renderDock(); }, 500);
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
  renderRecControls(); renderRecordings(); renderDock(); await saveRec(item); openRecording(item.id);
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
function noteRecording(text){
  let c = rec.current.clips.find(x=>x.id===rec.current.lastClip);
  if(!c){ const r=clipRecording({}); if(!r.moment) return {message:"Your note wasn't saved. "+r.message}; c=r.moment; }
  c.note = c.note ? c.note+" "+text : text; renderRecLive();
  return {message:`Note added to the clip at ${fmt(c.start)}: ${text}`};
}
function renderRecControls(){
  const on = rec.active;
  $("recBtn").textContent = on ? "Stop recording" : "Start recording"; $("recBtn").classList.toggle("stop", on);
  $("clipBtn").disabled = !on; $("recTime").hidden = !on; $("liveBox").hidden = !on; $("recDot").hidden = !on;
  ["consent","transcribe","recTitle"].forEach(id=>$(id).disabled=on);
  if(!on) $("recStatus").textContent = "";
}
function renderRecLive(){
  if(!rec.active) return;
  $("recTime").textContent = fmt(recElapsed());
  const c = rec.current;
  $("liveClips").textContent = c.clips.length ? `${plural(c.clips.length,"clip")} so far: ` + c.clips.map(x=>fmt(x.start)+(x.note?" ("+x.note+")":"")).join("; ") : "No clips yet. Press Clip or say “save that”.";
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
$("play").onclick=()=>{ clipEnd=null; const r = isPlayingNow() ? Marker.pause_episode() : Marker.resume_episode(); if(!/^(Playing|Paused)/.test(r.message)) say(r.message); renderDock(); };
$("back").onclick=()=>$("npBack").click();
$("fwd").onclick=()=>$("npFwd").click();
$("seek").oninput=e=>{ seekTo(+e.target.value); };
$("saveBtn").onclick=()=>say(Marker.save_moment().message);
$("loadBtn").onclick=()=>{ $("loader").hidden=!$("loader").hidden; };
$("sampleBtn").onclick=openSample;
$("backBtn").onclick=leaveEpisode;
$("showBackBtn").onclick=()=>setSub("browse");
$("exportBtn").onclick=()=>{ $("exportBox").hidden=false; $("copyMsg").textContent=""; renderExport(); window.scrollTo(0,0); };
$("closeExport").onclick=()=>$("exportBox").hidden=true;
$("withExcerpts").onchange=renderExport;
$("copyBtn").onclick=()=>copyText($("exportText"), $("copyMsg"));
async function send(text){ if(!text.trim()) return; const at = heardAt ?? (rec.active ? recElapsed() : current()); heardAt=null; const r = await handleCommand(text, at); say(r.message, r.items); renderDock(); }

document.addEventListener("keydown",e=>{
  if(e.target.closest("input,textarea,button,a") || e.metaKey||e.ctrlKey||e.altKey) return;
  if(e.key==="m"){ e.preventDefault(); $("micBtn").click(); return; }   /* m: speak */
  if(view!=="podcasts" || podSub!=="episode") return;
  if(e.code==="Space"){ e.preventDefault(); $("play").click(); } else if(e.key.toLowerCase()==="s") $("saveBtn").click();
});

/* Start: finish a Spotify sign-in if we're coming back from one, load the library, reopen the last episode. */
openEpisode(SAMPLE, EXAMPLES, {quiet:true});
renderDock(); loadLibrary();
spFinishLogin().then(() => { renderSpotifyStatus(); if(spTok) loadSpotifyRow(); if(spNotice) say(spNotice); });
{
  const h = location.hash.slice(1), last = readJSON("marker:last", null), meta = last && readJSON("marker:index",{})[last];
  if((h==="" || h==="podcasts") && meta && meta.kind!=="file") reopen(last, meta); else route();
}
DB.all().then(list => {
  recordings = (list||[]).map(r=>({transcript:[], clips:[], draft:{title:"",description:"",showNotes:""}, nextClip:1, ...r})).sort((a,b)=>b.created.localeCompare(a.created));
  renderRecordings(); if(view==="notes") renderNotes();
}).catch(()=>{ renderRecordings(); });
renderRecordings();

/* VoiceOS connection: MRKR's local server passes VoiceOS commands to this tab.
   Works when the page is served by that server, or from the public site (https) on the same computer. */
function setVoiceStatus(on){
  bridgeOn = on;
  $("vosStatus").classList.toggle("on", on);
  $("vosStatus").textContent = "VoiceOS";
  $("vosStatus").title = on ? "Press your VoiceOS key and speak." : "Install MRKR in VoiceOS (Settings, Agent Mode, Integrations, Install from folder), then press your VoiceOS key.";
}
function connectVoice(){
  if(!BRIDGE_URL && BRIDGE_URL!=="") return;
  let events;
  try{ events = new EventSource(BRIDGE_URL + "/events"); }catch(e){ return; }
  events.onopen = () => setVoiceStatus(true);
  events.onerror = () => { setVoiceStatus(false); if(BRIDGE_URL){ events.close(); setTimeout(connectVoice, 10000); } };   /* the site retries quietly */
  events.onmessage = async e => {
    const {id, tool, args} = JSON.parse(e.data);
    let result;
    try{ result = typeof Marker[tool]==="function" ? await Marker[tool](args||{}) : {message:"Unknown tool."}; }
    catch(err){ result = {message:"MRKR couldn't run that command."}; }
    if(!result?.message) result = {message:"Done."};
    say(result.message, result.items);
    fetch(BRIDGE_URL + "/api/result",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id,result:{message:result.message, items:result.items}})});
  };
}
connectVoice();
