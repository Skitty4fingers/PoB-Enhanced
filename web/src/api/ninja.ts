/**
 * Import from a poe.ninja character page. poe.ninja keeps its character API for its own site, so neither the server nor
 * this page requests anything from it. A bookmark button runs on the page the user has open, reads what it shows (the
 * Path of Building code, skills, weapons and quest rewards) and opens this app with that data after the "#", which browsers don't
 * send to servers.
 */

export interface PageCharacter {
  link: string;
  code: string;
  skills: { name: string; level: number | null }[][];
  weapons: { set: number; text: string }[];
  /** Missing when the bookmark is from before it read quest rewards; empty when the page showed none. */
  quests?: { id: number; status: string; title: string; text: string }[];
}

const PREFIX = "#ninja-import=";
const PROFILE = /^https:\/\/poe\.ninja\/poe2\/profile\/[^/]+\/[^/]+\/character\/([^/?#]+)/;

/** The character's name when the text is a poe.ninja profile link. */
export function profileCharacter(link?: string): string | null {
  const m = link?.trim().match(PROFILE);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
}

function read(): PageCharacter | null {
  if (!window.location.hash.startsWith(PREFIX)) return null;
  const raw = window.location.hash.slice(PREFIX.length);
  window.history.replaceState(null, "", window.location.pathname);
  try {
    const d = JSON.parse(decodeURIComponent(raw)) as PageCharacter;
    return typeof d.link === "string" && typeof d.code === "string" && Array.isArray(d.skills) && Array.isArray(d.weapons) ? d : null;
  } catch {
    return null;
  }
}

/** A character the bookmark button sent when it opened this page. Read once, before the tabs look at the hash. */
export const sentCharacter: PageCharacter | null = read();

// Runs on poe.ninja. Weapons come from the page's own "copy item code" buttons, pressed with the clipboard held back so
// the user's clipboard is left alone.
const SCRIPT = `(async()=>{
const code=[...document.querySelectorAll('input')].map(i=>i.value).find(v=>/^eN[\\w+\\/=-]{200,}$/.test(v));
if(location.hostname!=='poe.ninja'||!code){alert('Open a PoE2 character page on poe.ninja first, then press this again.');return}
const section=id=>document.getElementById(id)?.closest('section');
const skills=[];
const groups=new Map();
for(const gem of section('skills')?.querySelectorAll('[data-tooltip-id]')||[]){
const name=gem.querySelector('img')?.alt;
if(!name)continue;
const level=[...gem.querySelectorAll('span')].map(s=>s.textContent.trim()).filter(t=>/^\\d+$/.test(t)).pop();
if(!groups.has(gem.parentElement)){const g=[];groups.set(gem.parentElement,g);skills.push(g)}
groups.get(gem.parentElement).push({name,level:level?+level:null})}
const weapons=[];
const gear=section('equipment');
if(gear){
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const clip=navigator.clipboard;
let last='';
const held=clip&&Object.getOwnPropertyDescriptor(clip,'writeText');
const sets=['I','II','III'];
const tab=t=>[...gear.querySelectorAll('div')].find(d=>!d.children.length&&d.textContent===t);
const path=b=>{try{return atob(b.closest('[data-tooltip-id]').querySelector('img').src.split('/image/')[1].split('/')[0].replace(/-/g,'+').replace(/_/g,'/'))}catch{return ''}};
try{
if(clip){
Object.defineProperty(clip,'writeText',{configurable:true,value:async t=>{last=t}});
for(let i=0;i<3;i++){
const t=tab(sets[i]);
if(!t&&i)break;
if(t){t.click();await wait(150)}
for(const b of gear.querySelectorAll('button[aria-label="Copy Path of Building item code"]')){
if(!/2DItems\\/(Weapons|Quivers|Armours\\/(Shields|Bucklers|Foc))/.test(path(b)))continue;
last='';b.click();await wait(40);
if(last)weapons.push({set:i+1,text:last})}}
tab('I')?.click()}
}finally{
if(clip){delete clip.writeText;if(held)Object.defineProperty(clip,'writeText',held)}}}
const quests=[];
const views=[...section('tree')?.querySelectorAll('button[aria-pressed]')||[]];
if(views.length===2){
const shown=views.find(b=>b.getAttribute('aria-pressed')==='true');
views[1].click();
await new Promise(r=>setTimeout(r,150));
for(const row of document.querySelectorAll('[data-quest-reward]')){
const [title,...rest]=row.innerText.split('\\n').map(t=>t.trim()).filter(Boolean);
const status=row.dataset.questRewardStatus;
quests.push({id:+row.dataset.questReward,status,title:title||'',text:status==='earned'&&!row.querySelector('[data-unknown-pick]')?rest.join('\\n'):''})}
shown?.click()}
location.href=TARGET+encodeURIComponent(JSON.stringify({link:location.origin+location.pathname,code,skills,weapons,quests}))
})()`;

/** The bookmark's address. It always imports into the given workspace. */
export const bookmarkUrl = (workspaceUrl: string) =>
  `javascript:${encodeURIComponent(SCRIPT.replace(/\n/g, "").replace("TARGET", JSON.stringify(workspaceUrl + PREFIX)))}`;
