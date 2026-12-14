import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import styled, { css, keyframes } from 'styled-components';
import {
  collection, deleteDoc, getDocs, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { toDate } from '../utils/dates';
import { useKeyboardOpen } from '../hooks/useKeyboardOpen';
import { COMMON_EMOJIS, QUICK_REACTIONS } from '../data/commonEmojis';
import { roomChannel } from '../lib/chatChannels';
import { ensureThread, pinToBoard, unpinFromBoard } from '../lib/chatPanels';
import { announce, callNotify } from '../lib/notify';
import { MessageText, LinkCard } from './chat/MessageText';
import { useDirectory, usePresence } from '../lib/chatPeople';
import { findUrls, mentionedHandles } from '../features/chat/text';
import { BoardPanel, ChatToolbar, SharedPanel, ThreadsPanel } from './chat/ChatPanels';
import { useShared, useThreads } from '../hooks/useChatPanels';
import { callMedia, uploadChatFile } from '../lib/media';
import { chatUploadError, isAudioUpload, isImageUpload, isVideoUpload } from '../utils/chatFiles';
import { getChatReadAt, getPanelSeenAt, setChatReadAt, setPanelSeenAt, subscribeReadState } from '../utils/readState';

// --vl-height is the visible height above the iOS keyboard (set by ViewportShell); elsewhere it falls back to 100vh.
// The chat is exactly as tall as the visible area between the top bar and the bottom nav (or the keyboard),
// so only the message list scrolls. overflow:clip (not hidden) keeps the pinned header's sticky positioning working.
const Page = styled.div`height:calc(100vh - var(--topbar-height) - ${p=>p.$keyboardOpen?'0px':'var(--bottomnav-height)'}); height:calc(var(--vl-height, 100dvh) - var(--topbar-height) - ${p=>p.$keyboardOpen?'0px':'var(--bottomnav-height)'}); display:flex; flex-direction:column; overflow:hidden; overflow:clip; position:relative;${p=>p.$embedded&&css`height:calc(100vh - 100px);height:calc(100dvh - 100px);width:100%;max-width:820px;margin:0 auto;border:1.5px solid var(--border);border-radius:18px;background:var(--bg-primary);--topbar-height:0px;`}`;
// Title banner + search + Board/Shared/Threads, frozen under the app's top bar even if the page scrolls.
const Pinned = styled.div`position:sticky; top:var(--topbar-height); z-index:150; flex-shrink:0; background:var(--bg-card); box-shadow:0 4px 12px -8px var(--shadow);`;
// Board · Shared · Threads on the left, search on the right — one row.
const ToolRow = styled.div`display:flex;align-items:center;gap:.5rem;padding:.45rem .75rem;background:var(--bg-secondary);border-bottom:1px solid var(--border);
  input{flex:1;min-width:0;padding:.4rem .75rem;border:1.5px solid var(--border);border-radius:20px;font-size:.84rem;background:var(--bg-card);color:var(--text-primary);box-sizing:border-box;&:focus{outline:none;border-color:var(--amber);}}`;
const TitleBtn = styled.button`border:none;background:none;padding:.15rem .3rem .15rem 0;margin:0;text-align:left;cursor:pointer;color:inherit;font:inherit;border-radius:10px;min-width:0;&:hover{transform:none;box-shadow:none;}&:focus-visible{outline:2px solid var(--amber);outline-offset:2px;}`;
const Caret = styled.span`display:inline-block;font-size:.8rem;margin-left:.25rem;color:var(--text-muted);transition:transform .18s;transform:${p=>p.$open?'rotate(180deg)':'none'};`;
const Backdrop = styled.div`position:fixed;inset:0;z-index:160;`;
const People = styled.div`position:absolute;top:calc(100% - .3rem);left:.75rem;z-index:170;width:min(380px,calc(100% - 1.5rem));max-height:min(62vh,520px);display:flex;flex-direction:column;background:var(--bg-card);border:1.5px solid var(--border);border-radius:16px;box-shadow:var(--shadow-lg);overflow:hidden;animation:${keyframes`from{opacity:0;transform:translateY(-6px);}to{opacity:1;transform:none;}`} .16s ease-out;
  .top{padding:.7rem .85rem .5rem;border-bottom:1px solid var(--border);} .top b{font-size:.88rem;color:var(--text-primary);} .top small{display:block;font-size:.72rem;color:var(--text-muted);margin:.1rem 0 .45rem;}
  .top input{width:100%;box-sizing:border-box;padding:.4rem .65rem;border:1.5px solid var(--border);border-radius:10px;font-size:.84rem;background:var(--bg-secondary);color:var(--text-primary);}
  ul{list-style:none;margin:0;padding:.3rem;overflow-y:auto;} .none{padding:1rem;text-align:center;font-size:.82rem;color:var(--text-muted);}`;
const Person = styled.button`width:100%;display:flex;align-items:center;gap:.6rem;border:none;background:transparent;border-radius:10px;padding:.45rem .55rem;cursor:pointer;text-align:left;color:var(--text-primary);&:hover{background:var(--bg-secondary);transform:none;box-shadow:none;}
  .n{flex:1;min-width:0;display:flex;flex-direction:column;} .n b{font-size:.86rem;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;} .n span{font-size:.74rem;color:var(--text-muted);}
  .tag{font-size:.58rem;font-weight:800;letter-spacing:.05em;text-transform:uppercase;background:var(--warning-bg);color:var(--warning);border-radius:999px;padding:.08rem .4rem;}
  .act{font-size:.7rem;color:var(--amber);font-weight:700;opacity:0;} &:hover .act,&:focus-visible .act{opacity:1;}`;
const Dot = styled.span`width:10px;height:10px;border-radius:50%;flex-shrink:0;background:${p=>p.$on?'#22c55e':'#fff'};border:1.5px solid ${p=>p.$on?'#16a34a':'var(--border)'};box-shadow:${p=>p.$on?'0 0 0 3px rgba(34,197,94,.18)':'none'};`;
const Suggest = styled.div`position:absolute;bottom:100%;left:.75rem;right:.75rem;max-width:380px;margin-bottom:.3rem;background:var(--bg-card);border:1.5px solid var(--border);border-radius:14px;box-shadow:var(--shadow-lg);padding:.3rem;z-index:215;`;
const SeenBtn = styled.button`display:inline-flex;align-items:center;gap:.2rem;border:none;background:none;padding:0 .1rem;cursor:pointer;color:var(--text-muted);font-size:.65rem;line-height:1;svg{width:12px;height:12px;}&:hover{color:var(--brown-dark);transform:none;box-shadow:none;}`;
const Header = styled.div`position:relative;padding:.75rem 1.25rem .6rem; border-bottom:1.5px solid var(--border); background:var(--bg-card); flex-shrink:0;`;
const HeaderRow = styled.div`display:flex; align-items:center; justify-content:space-between; gap:.75rem;`;
const HeaderTitle = styled.h2`font-family:Georgia,serif;font-size:1.1rem;color:var(--brown-dark);margin:0;`;
const HeaderSub = styled.p`font-size:.75rem;color:var(--text-muted);margin:0;`;
const HeaderActions = styled.div`display:flex;gap:.35rem;`;
const IconBtn = styled.button`border:1px solid var(--border);background:var(--bg-secondary);border-radius:10px;width:38px;height:38px;cursor:pointer;color:var(--text-primary);`;
// The toolbar floats over the top-right of the message list.
const MessagesArea = styled.div`position:relative;flex:1;min-height:0;display:flex;flex-direction:column;`;
const SystemLine = styled.button`align-self:center;display:inline-flex;align-items:center;gap:.35rem;margin:.35rem auto;border:1px solid var(--border);background:var(--bg-secondary);color:var(--text-secondary);border-radius:999px;padding:.3rem .8rem;font-size:.72rem;font-weight:600;cursor:pointer;&:hover{border-color:var(--amber);color:var(--brown-dark);transform:none;box-shadow:none;}`;
const Messages = styled.div`flex:1;overflow-y:auto;overscroll-behavior:contain;padding:1rem 1rem ${p=>p.$embedded?'1rem':'7rem'};display:flex;flex-direction:column;gap:.55rem;justify-content:flex-end;`;
const EmptyState = styled.div`display:flex;flex-direction:column;align-items:center;justify-content:center;flex:1;color:var(--text-muted);text-align:center;gap:.4rem;padding:2rem 1rem;`;
const inMine = keyframes`from{opacity:0;transform:translateY(14px) scale(.9);}to{opacity:1;transform:none;}`;
const inTheirs = keyframes`from{opacity:0;transform:translateX(-14px) translateY(8px) scale(.92);}to{opacity:1;transform:none;}`;
const popKf = keyframes`0%{transform:scale(.5);opacity:0;}70%{transform:scale(1.2);}100%{transform:scale(1);opacity:1;}`;
const dotKf = keyframes`0%,60%,100%{transform:translateY(0);opacity:.4;}30%{transform:translateY(-4px);opacity:1;}`;
const menuIn = keyframes`from{opacity:0;transform:scale(.92) translateY(8px);}to{opacity:1;transform:none;}`;
const flashKf = keyframes`0%,100%{box-shadow:0 0 0 0 rgba(217,119,6,0);}30%{box-shadow:0 0 0 4px rgba(217,119,6,.55);}`;
const Bubble = styled.div`display:flex;flex-direction:${p=>p.$mine?'row-reverse':'row'};align-items:flex-end;gap:.5rem;${p=>p.$fresh&&css`transform-origin:${p.$mine?'bottom right':'bottom left'};animation:${p.$mine?inMine:inTheirs} .32s cubic-bezier(.2,.9,.3,1.2) both;`}@media (prefers-reduced-motion:reduce){animation:none;}`;
const UnreadLine = styled.div`display:flex;align-items:center;gap:.6rem;margin:.9rem 0 .5rem;color:#dc2626;font-size:.7rem;font-weight:700;letter-spacing:.04em;text-transform:uppercase;animation:${menuIn} .3s ease-out;&::before,&::after{content:'';flex:1;height:1px;background:#dc2626;opacity:.45;}`;
const TypingBubble = styled.div`align-self:flex-start;display:flex;gap:4px;align-items:center;background:var(--bg-card);border:1.5px solid var(--border);border-radius:16px 16px 16px 4px;padding:.65rem .8rem;margin-left:38px;animation:${inTheirs} .25s ease-out;span{width:6px;height:6px;border-radius:50%;background:var(--text-muted);animation:${dotKf} 1.1s infinite;}span:nth-child(2){animation-delay:.15s;}span:nth-child(3){animation-delay:.3s;}`;
const MenuOverlay = styled.div`position:fixed;inset:0;z-index:700;display:flex;flex-direction:column;justify-content:center;align-items:${p=>p.$mine?'flex-end':'flex-start'};gap:.6rem;padding:1.25rem;background:rgba(20,10,0,.45);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);animation:${keyframes`from{opacity:0;}to{opacity:1;}`} .18s ease-out;`;
const MenuReactions = styled.div`display:flex;gap:.15rem;background:var(--bg-card);border:1.5px solid var(--border);border-radius:999px;padding:.3rem .45rem;box-shadow:var(--shadow-lg);animation:${menuIn} .2s ease-out;max-width:100%;overflow-x:auto;`;
const MenuReact = styled.button`border:none;background:${p=>p.$active?'var(--warning-bg)':'transparent'};border-radius:50%;width:40px;height:40px;font-size:1.4rem;cursor:pointer;transition:transform .12s;&:active{transform:scale(1.3);}`;
const MenuPreview = styled.div`max-width:min(86%,520px);max-height:30vh;overflow:hidden;animation:${menuIn} .22s ease-out;`;
const MenuList = styled.div`width:min(260px,100%);background:var(--bg-card);border:1.5px solid var(--border);border-radius:16px;overflow:hidden;box-shadow:var(--shadow-lg);animation:${menuIn} .24s ease-out;`;
const MenuItem = styled.button`width:100%;display:flex;align-items:center;justify-content:space-between;gap:.6rem;border:none;background:transparent;padding:.8rem 1rem;font-size:.95rem;color:${p=>p.$danger?'#dc2626':'var(--text-primary)'};cursor:pointer;text-align:left;&+&{border-top:1px solid var(--border);}&:hover:not(:disabled){transform:none;box-shadow:none;background:var(--bg-secondary);}&:active{background:var(--bg-secondary);}`;
const AvatarDot = styled.div`width:30px;height:30px;border-radius:50%;flex-shrink:0;background:linear-gradient(135deg,#78350f,#d97706);color:white;font-size:.75rem;font-weight:700;display:flex;align-items:center;justify-content:center;`;
const BubbleContent = styled.div`max-width:min(78%,520px);position:relative;`;
const BubbleName = styled.p`font-size:.68rem;color:var(--text-muted);margin:0 0 .2rem;text-align:${p=>p.$mine?'right':'left'};`;
const BubbleText = styled.div`user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;transition:transform .12s ease;&:active{transform:scale(.97);}${p=>p.$flash&&css`animation:${flashKf} 1.6s ease-out;`}background:${p=>p.$mine?'linear-gradient(135deg,#78350f,#d97706)':'var(--bg-card)'};color:${p=>p.$mine?'white':'var(--text-primary)'};border:${p=>p.$mine?'none':'1.5px solid var(--border)'};border-radius:${p=>p.$mine?'16px 16px 4px 16px':'16px 16px 16px 4px'};padding:.6rem .9rem;font-size:.9rem;line-height:1.45;word-break:break-word;`;
const Meta = styled.div`display:flex;align-items:center;gap:.4rem;margin-top:.2rem;justify-content:${p=>p.$mine?'flex-end':'flex-start'};`;
const MetaText = styled.span`font-size:.65rem;color:var(--text-muted);`;
const Edited = styled.span`font-size:.62rem;color:var(--text-muted);font-style:italic;`;
const MiniBtn = styled.button`border:1px solid var(--border);background:var(--bg-card);color:var(--text-secondary);border-radius:999px;padding:.2rem .45rem;font-size:.72rem;cursor:pointer;`;
const Reactions = styled.div`display:flex;gap:.25rem;flex-wrap:wrap;margin-top:.3rem;justify-content:${p=>p.$mine?'flex-end':'flex-start'};`;
const Reaction = styled.button`animation:${popKf} .28s ease-out;border:1px solid ${p=>p.$active?'var(--amber)':'var(--border)'};background:${p=>p.$active?'var(--warning-bg)':'var(--bg-card)'};border-radius:999px;padding:.18rem .42rem;font-size:.72rem;cursor:pointer;`;
const ReplyPreview = styled.div`border-left:3px solid var(--amber);background:rgba(217,119,6,.08);padding:.35rem .55rem;margin-bottom:.35rem;border-radius:6px;font-size:.72rem;color:var(--text-secondary);cursor:pointer;`;
const Attachment = styled.a`display:flex;align-items:center;gap:.5rem;padding:.5rem;border-radius:10px;background:rgba(255,255,255,.12);color:inherit;text-decoration:none;margin-bottom:.35rem;`;
const ComposerWrap = styled.div`position:fixed;left:0;right:0;bottom:${p=>p.$keyboardOpen?'0':'var(--bottomnav-height)'};z-index:200;background:var(--bg-card);border-top:1.5px solid var(--border);padding-bottom:${p=>p.$keyboardOpen?'env(safe-area-inset-bottom)':'0'};${p=>p.$embedded&&css`position:relative;bottom:0;`}`;
const Composer = styled.div`padding:.55rem 1rem .7rem;display:flex;gap:.4rem;align-items:flex-end;`;
const TextArea = styled.textarea`flex:1;padding:.65rem .9rem;border:1.5px solid var(--border);border-radius:20px;font-size:.9rem;resize:none;max-height:120px;font-family:inherit;background:var(--bg-secondary);color:var(--text-primary);line-height:1.4;box-sizing:border-box;&:focus{outline:none;border-color:var(--amber);}`;
const SendBtn = styled.button`width:42px;height:42px;border-radius:50%;border:none;flex-shrink:0;transition:transform .15s,background .2s;&:not(:disabled):active{transform:scale(.88) rotate(-12deg);}background:${p=>p.disabled?'var(--border)':'linear-gradient(135deg,#78350f,#d97706)'};color:white;font-size:1.1rem;cursor:${p=>p.disabled?'default':'pointer'};`;
const ToolBtn = styled.button`width:42px;height:42px;border-radius:50%;border:1px solid var(--border);background:var(--bg-secondary);cursor:pointer;font-size:1rem;`;
const Picker = styled.div`position:absolute;bottom:76px;left:10px;right:10px;background:var(--bg-card);border:1.5px solid var(--border);border-radius:16px;box-shadow:var(--shadow-lg);padding:.65rem;max-height:280px;overflow:auto;z-index:210;`;
const EmojiGrid = styled.div`display:grid;grid-template-columns:repeat(8,1fr);gap:.15rem;`;
const EmojiBtn = styled.button`border:none;background:transparent;font-size:1.35rem;padding:.35rem;cursor:pointer;border-radius:8px;&:hover{background:var(--bg-secondary);}`;
const Quick = styled.div`display:flex;gap:.25rem;padding:.3rem 0;`;
const Overlay = styled.div`position:fixed;inset:0;background:rgba(15,23,42,.35);z-index:500;display:flex;align-items:flex-end;justify-content:center;padding:1rem;`;
const Modal = styled.div`background:var(--bg-card);border:1.5px solid var(--border);border-radius:18px;padding:1rem;width:min(100%,520px);box-shadow:var(--shadow-lg);max-height:80vh;overflow:auto;`;
const FileRow = styled.div`animation:${menuIn} .2s ease-out;display:flex;align-items:center;justify-content:space-between;gap:.5rem;padding:.55rem;border:1px solid var(--border);border-radius:10px;margin-top:.4rem;`;
const Hint = styled.p`font-size:.7rem;color:var(--text-muted);margin:0;padding:.3rem 1rem 0;`;
const Status = styled.p`transition:opacity .2s;font-size:.68rem;color:var(--text-muted);text-align:right;margin:0 .7rem .15rem;min-height:1em;`;

const BackBtn = styled.button`border:none;background:none;font-size:1.5rem;line-height:1;cursor:pointer;color:var(--text-primary);padding:.2rem .35rem .3rem 0;&:hover{transform:none;box-shadow:none;color:var(--amber);}`;
const PeerRow = styled.div`display:flex;align-items:center;gap:.6rem;min-width:0;flex:1;
  .av{position:relative;width:38px;height:38px;border-radius:50%;flex-shrink:0;background:linear-gradient(135deg,#78350f,#d97706);color:#fff;font-weight:700;display:flex;align-items:center;justify-content:center;}
  .av img{width:100%;height:100%;border-radius:50%;object-fit:cover;} .av i{position:absolute;right:-1px;bottom:-1px;}
  h2{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}`;
const Media = styled.video`display:block;width:min(320px,62vw);max-height:300px;border-radius:10px;margin-bottom:.35rem;background:#000;`;
const Audio = styled.audio`display:block;width:min(300px,62vw);margin-bottom:.35rem;`;

const msOf=(ts)=>toDate(ts)?.getTime()??Date.now();
function formatTime(ts){const d=toDate(ts);return d?d.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}):'';}
function formatSize(b){return b>=1048576?`${(b/1048576).toFixed(1)} MB`:`${Math.max(1,Math.round(b/1024))} KB`;}
function initials(name){return name?.[0]?.toUpperCase()||'?';}
const EyeIcon=()=><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M1.5 12S5.5 4.5 12 4.5 22.5 12 22.5 12 18.5 19.5 12 19.5 1.5 12 1.5 12Z"/><circle cx="12" cy="12" r="3"/></svg>;
function dateLabel(ts){const d=toDate(ts);if(!d)return '';const now=new Date();const y=new Date(now);y.setDate(now.getDate()-1);if(d.toDateString()===now.toDateString())return 'Today';if(d.toDateString()===y.toDateString())return 'Yesterday';return d.toLocaleDateString([], {month:'short',day:'numeric',year:d.getFullYear()!==now.getFullYear()?'numeric':undefined});}

export default function ChatRoom({room,channel:givenChannel,peer,onBack,embedded=false,icon,title,subtitleSuffix='',userProfile,hasAccess=true,noAccessTitle,noAccessBody}){
  const channel=useMemo(()=>givenChannel||roomChannel(room),[givenChannel,room]);
  const direct=channel.direct; const chatKey=channel.key;
  const [messages,setMessages]=useState([]); const [text,setText]=useState(''); const [search,setSearch]=useState('');
  const [sending,setSending]=useState(false); const [status,setStatus]=useState(''); const [editingId,setEditingId]=useState(null); const [editText,setEditText]=useState('');
  const [emojiOpen,setEmojiOpen]=useState(false); const [menu,setMenu]=useState(null);
  const [panel,setPanel]=useState(null); const [threadId,setThreadId]=useState(null); const [boardFocus,setBoardFocus]=useState(null); const [,bumpSeen]=useState(0);
  const [reactions,setReactions]=useState([]); const [attachments,setAttachments]=useState([]); const [uploading,setUploading]=useState(false);
  const [showInfo,setShowInfo]=useState(false); const [typing,setTyping]=useState([]);
  const [peopleOpen,setPeopleOpen]=useState(false); const [peopleFilter,setPeopleFilter]=useState(''); const [mention,setMention]=useState(null); const [mentionIdx,setMentionIdx]=useState(0);
  const [readPos,setReadPos]=useState({}); const [legacyReads,setLegacyReads]=useState([]); const [seenFor,setSeenFor]=useState(null); const lastReadWrite=useRef(0); const textRef=useRef(null);
  const [fileUrls,setFileUrls]=useState({}); const isAdmin=['admin','superadmin'].includes(userProfile?.role);
  const location=useLocation(); const targetId=new URLSearchParams(location.search).get('m'); const threadParam=new URLSearchParams(location.search).get('thread');
  const [initialIds,setInitialIds]=useState(null); const [unreadMark,setUnreadMark]=useState(null); const [flashId,setFlashId]=useState(null);
  const seeded=useRef(false); const didScroll=useRef(false); const lineRef=useRef(null); const press=useRef(null);
  const bottomRef=useRef(null); const typingTimer=useRef(null); const fileInput=useRef(null); const myUid=userProfile?.uid; const {open:isKeyboardVisible}=useKeyboardOpen();

  useEffect(()=>{
    if(!hasAccess)return;
    seeded.current=false;didScroll.current=false;
    return onSnapshot(channel.messagesQuery(),s=>{
      const rows=s.docs.map(d=>({id:d.id,...d.data()}));
      if(!seeded.current){
        // First load: remember what was already here (so only later arrivals animate in)
        // and where the "unread" divider belongs.
        seeded.current=true;
        const readAt=getChatReadAt(myUid,chatKey);
        const unread=rows.filter(m=>m.senderId!==myUid&&msOf(m.createdAt)>readAt);
        setInitialIds(new Set(rows.map(r=>r.id)));
        setUnreadMark({id:unread[0]?.id||null,count:unread.length});
      }
      setMessages(rows);
    },e=>console.error('Messages listener failed',e));
  },[hasAccess,channel,chatKey,myUid]);
  useEffect(()=>{if(!hasAccess)return;return onSnapshot(channel.reactionsQuery(),s=>setReactions(s.docs.map(d=>({id:d.id,...d.data()}))),e=>console.error('Reactions listener failed',e));},[hasAccess,channel]);
  useEffect(()=>{if(!hasAccess)return;return onSnapshot(channel.typingQuery(),s=>setTyping(s.docs.map(d=>d.data()).filter(x=>x.userId!==myUid&&x.expiresAt?.toMillis?.()>Date.now())),e=>console.error('Typing listener failed',e));},[hasAccess,channel,myUid]);
  // How far everyone has read (chatReads), plus the older per-message receipts (messageReads), read once.
  useEffect(()=>{if(!hasAccess)return;return channel.subscribeReads(setReadPos,e=>console.error('Reads listener failed',e));},[hasAccess,channel]);
  useEffect(()=>{if(!hasAccess||direct)return;getDocs(query(collection(db,'messageReads'),where('room','==',room))).then(s=>setLegacyReads(s.docs.map(d=>d.data()))).catch(()=>{});},[hasAccess,direct,room]);
  const directory=useDirectory(hasAccess&&!direct); const presence=usePresence(hasAccess);
  const members=useMemo(()=>direct?[peer,{uid:myUid,name:userProfile?.name}].filter(p=>p?.uid).map(p=>({uid:p.uid,name:p.name||'Member',handle:''})):directory.members,[direct,peer,myUid,userProfile?.name,directory.members]);
  const byHandle=useMemo(()=>new Map(members.map(m=>[m.handle,m])),[members]);
  const handleSet=useMemo(()=>new Set(members.map(m=>m.handle)),[members]);
  const nameOf=useMemo(()=>Object.fromEntries(members.map(m=>[m.uid,m.name])),[members]);
  const myHandle=members.find(m=>m.uid===myUid)?.handle;
  const positions=useMemo(()=>{
    const created=Object.fromEntries(messages.map(m=>[m.id,toDate(m.createdAt)?.getTime()||0]));
    const pos={};
    for(const r of legacyReads){const t=created[r.messageId];if(t&&r.userId)pos[r.userId]=Math.max(pos[r.userId]||0,t);}
    for(const [u,t] of Object.entries(readPos))pos[u]=Math.max(pos[u]||0,t);
    return pos;
  },[messages,legacyReads,readPos]);
  // Who has seen a message: everyone (except whoever sent it) who has read up to it.
  const readersOf=(m)=>{const t=toDate(m.createdAt)?.getTime();if(!t)return[];return Object.entries(positions).filter(([u,p])=>u!==m.senderId&&p>=t&&(!members.length||nameOf[u])).map(([u])=>u);};
  const people=useMemo(()=>{const f=peopleFilter.trim().toLowerCase().replace(/^@/,'');return members.filter(p=>!f||p.name.toLowerCase().includes(f)||p.handle.includes(f)).sort((a,b)=>Number(presence.isActive(b.uid))-Number(presence.isActive(a.uid))||a.name.localeCompare(b.name));},[members,peopleFilter,presence]);
  const activeCount=members.filter(p=>presence.isActive(p.uid)).length;
  const suggestions=mention?members.filter(p=>p.uid!==myUid&&(p.handle.startsWith(mention.q)||p.name.toLowerCase().split(/\s+/).some(w=>w.startsWith(mention.q)))).slice(0,6):[];
  const threads=useThreads(room,isAdmin,hasAccess&&!direct); const shared=useShared(room,hasAccess&&!direct);
  useEffect(()=>subscribeReadState(()=>bumpSeen(n=>n+1)),[]);
  useEffect(()=>{if(isKeyboardVisible)setTimeout(()=>bottomRef.current?.scrollIntoView({behavior:'smooth'}),100);},[isKeyboardVisible]);
  const hasMessages=messages.length>0;
  useEffect(()=>{
    if(!messages.length)return;
    if(!didScroll.current){
      didScroll.current=true;
      if(targetId)return; // jumping to a searched message instead
      if(unreadMark?.id&&lineRef.current){lineRef.current.scrollIntoView({block:'start'});return;}
      bottomRef.current?.scrollIntoView({behavior:'auto'});return;
    }
    bottomRef.current?.scrollIntoView({behavior:'smooth'});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[messages.length]);
  useEffect(()=>{
    if(!targetId||!hasMessages)return;
    const el=document.getElementById(`message-${targetId}`);
    if(!el)return;
    el.scrollIntoView({behavior:'smooth',block:'center'});
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFlashId(targetId);
    const t=setTimeout(()=>setFlashId(null),1800);
    return()=>clearTimeout(t);
  },[targetId,hasMessages]);
  // Everything on screen counts as read; this is what clears the profile dot.
  useEffect(()=>{
    if(!hasAccess||!myUid||!messages.length)return;
    const mark=()=>{if(!document.hidden)setChatReadAt(myUid,chatKey,Math.max(...messages.map(m=>msOf(m.createdAt))));};
    mark();document.addEventListener('visibilitychange',mark);
    return()=>document.removeEventListener('visibilitychange',mark);
  },[messages,myUid,chatKey,hasAccess]);
  useEffect(()=>{
    if(!menu)return;
    const onKey=e=>{if(e.key==='Escape')setMenu(null);};
    window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey);
  },[menu]);
  useEffect(()=>()=>{if(press.current)clearTimeout(press.current.timer);},[]);
  // Read position for the 👁 counts: the newest message on screen (only ever moves forward).
  useEffect(()=>{
    if(!hasAccess||!myUid)return;
    const latest=messages.reduce((m,x)=>Math.max(m,toDate(x.createdAt)?.getTime()||0),0);
    const write=()=>{if(document.hidden||!latest||latest<=Math.max(lastReadWrite.current,readPos[myUid]||0))return;lastReadWrite.current=latest;channel.writeRead(myUid,latest).catch(()=>{lastReadWrite.current=0;});};
    write();document.addEventListener('visibilitychange',write);
    return()=>document.removeEventListener('visibilitychange',write);
  },[messages,myUid,channel,hasAccess,readPos]);

  // Files live in a private bucket, so each B2 attachment needs a short-lived signed link.
  useEffect(()=>{
    if(!hasAccess)return;
    const missing=[...new Set(messages.flatMap(m=>(m.attachments||[]).map(a=>a.key).filter(k=>k&&!fileUrls[k])))];
    if(!missing.length)return;
    let cancelled=false;
    callMedia('chat-urls',{keys:missing}).then(r=>{if(!cancelled)setFileUrls(u=>({...u,...r.urls}));}).catch(err=>console.error('Chat file links failed',err));
    return ()=>{cancelled=true;};
  },[messages,hasAccess,fileUrls]);

  const displayed=useMemo(()=>search?messages.filter(m=>`${m.text||''} ${m.senderName||''}`.toLowerCase().includes(search.toLowerCase())):messages,[messages,search]);
  const reactionMap=useMemo(()=>reactions.reduce((a,r)=>{(a[r.messageId]??=[]).push(r);return a;},{}),[reactions]);
  // Red dots: anything newer than when this person last opened that panel.
  const newest=(rows,field)=>rows.reduce((m,r)=>Math.max(m,toDate(r[field])?.getTime()??0),0);
  const dots=myUid&&hasAccess&&!direct?{
    board:newest(messages.filter(m=>m.pinned&&m.type!=='system'),'pinnedAt')>getPanelSeenAt(myUid,room,'board'),
    shared:newest(shared,'createdAt')>getPanelSeenAt(myUid,room,'shared'),
    threads:newest(threads,'lastReplyAt')>getPanelSeenAt(myUid,room,'threads'),
  }:{};
  // Opened from a "new reply" notification: go straight to that thread.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(()=>{if(threadParam&&hasAccess&&!direct)openPanel('threads',{threadId:threadParam});},[threadParam,hasAccess]);
  function openPanel(name,opts={}){setPanelSeenAt(myUid,room,name);setPanel(name);if(name==='threads')setThreadId(opts.threadId||null);if(name==='board')setBoardFocus(opts.focus||null);}
  function closePanel(){if(panel)setPanelSeenAt(myUid,room,panel);setPanel(null);setThreadId(null);setBoardFocus(null);}
  function showInChat(id){closePanel();const el=document.getElementById(`message-${id}`);if(el){el.scrollIntoView({behavior:'smooth',block:'center'});setFlashId(id);setTimeout(()=>setFlashId(null),1800);}}
  async function startThread(msg){try{const id=await ensureThread(msg,{uid:myUid,name:userProfile?.name});openPanel('threads',{threadId:id});}catch(e){console.error(e);setStatus("Couldn't open the thread");}}

  async function setTypingState(value){
    if(!myUid)return;
    if(!value){await deleteDoc(channel.typingRef(myUid)).catch(()=>{});return;}
    await setDoc(channel.typingRef(myUid),{...channel.typingBase,userId:myUid,userName:userProfile?.name||'Student',expiresAt:new Date(Date.now()+5000)}).catch(()=>{});
    clearTimeout(typingTimer.current);typingTimer.current=setTimeout(()=>setTypingState(false),3500);
  }

  async function handleSend(){const trimmed=text.trim();if((!trimmed&&!attachments.length)||sending)return;setSending(true);setStatus('Sending…');const draftAttachments=attachments;setText('');setAttachments([]);await setTypingState(false);
    const mentions=[...new Set(mentionedHandles(trimmed).map(h=>byHandle.get(h)?.uid).filter(u=>u&&u!==myUid))].slice(0,25);setMention(null);
    try{const sentId=await channel.send({text:trimmed,senderId:myUid,senderName:userProfile?.name||'Student',edited:false,createdAt:serverTimestamp(),attachments:draftAttachments,...(mentions.length?{mentions}:{})});announce(...channel.announceMessage(sentId));if(findUrls(trimmed).length)callNotify('/link-preview',channel.previewBody(sentId)).catch(()=>{});setStatus('Sent ✓');setTimeout(()=>setStatus(''),1800);}catch(e){console.error(e);setText(trimmed);setAttachments(draftAttachments);setStatus('Not sent — try again');}finally{setSending(false);}}
  async function handleEdit(msg){const trimmed=editText.trim();if(!trimmed)return;try{await updateDoc(channel.messageRef(msg.id),{text:trimmed,edited:true,editedAt:serverTimestamp()});setEditingId(null);if(messages.at(-1)?.id===msg.id)await channel.afterChange(trimmed);if(findUrls(trimmed)[0]!==msg.linkPreview?.url&&(findUrls(trimmed).length||msg.linkPreview))callNotify('/link-preview',channel.previewBody(msg.id)).catch(()=>{});}catch(e){console.error(e);}}
  // @mentions: typing "@jo" offers people; picking one writes their @handle.
  function onType(e){const v=e.target.value;setText(v);setTypingState(Boolean(v.trim()));if(direct)return;const caret=e.target.selectionStart??v.length;const m=/(^|\s)@([a-z0-9._]{0,24})$/i.exec(v.slice(0,caret));setMention(m?{q:m[2].toLowerCase(),start:caret-m[2].length-1}:null);setMentionIdx(0);}
  function pickMention(p){const caret=textRef.current?.selectionStart??text.length;const start=mention?mention.start:caret;const next=`${text.slice(0,start)}@${p.handle} ${text.slice(caret)}`;const pos=start+p.handle.length+2;setText(next);setMention(null);requestAnimationFrame(()=>{textRef.current?.focus();textRef.current?.setSelectionRange(pos,pos);});}
  function mentionFromList(p){setText(t=>`${t}${t&&!/\s$/.test(t)?' ':''}@${p.handle} `);setPeopleOpen(false);setTimeout(()=>textRef.current?.focus(),60);}
  async function deleteMessage(msg){if(!confirm('Delete this message?'))return;try{const newest=messages.at(-1)?.id===msg.id;await deleteDoc(channel.messageRef(msg.id));if(newest)await channel.afterChange('Message deleted');}catch(e){console.error(e);}}
  async function toggleReaction(msg,emoji){const own=reactionMap[msg.id]?.find(r=>r.userId===myUid);const ref=channel.reactionRef(msg.id,myUid);try{if(own?.emoji===emoji)await deleteDoc(ref);else await setDoc(ref,{...channel.reactionBase,messageId:msg.id,userId:myUid,userName:userProfile?.name||'Student',emoji,updatedAt:serverTimestamp()});}catch(e){console.error(e);}}
  async function togglePin(msg){if(!isAdmin)return;try{if(msg.pinned)await unpinFromBoard(msg);else await pinToBoard({...msg,room},{uid:myUid,name:userProfile?.name});}catch(e){console.error(e);setStatus("Couldn't update the board");}}
  async function attachFiles(e){
    const files=[...e.target.files].slice(0,5);e.target.value='';
    if(!files.length)return;
    // Check every file up front so a rejected image names the reason instead of silently vanishing.
    const problems=files.map(f=>chatUploadError({name:f.name,contentType:f.type,size:f.size,isAdmin})&&`${f.name}: ${chatUploadError({name:f.name,contentType:f.type,size:f.size,isAdmin})}`).filter(Boolean);
    const allowed=files.filter(f=>!chatUploadError({name:f.name,contentType:f.type,size:f.size,isAdmin}));
    setStatus(problems.join(' · '));
    if(!allowed.length)return;
    setUploading(true);
    try{
      const uploaded=[];
      for(const file of allowed){
        setStatus(`Uploading ${file.name}… 0%`);
        uploaded.push(await uploadChatFile(channel.uploadTarget,file,isAdmin,p=>setStatus(`Uploading ${file.name}… ${Math.round(p*100)}%`)));
      }
      setAttachments(a=>[...a,...uploaded]);
      setStatus(problems.join(' · '));
    }catch(err){console.error(err);setStatus(err.message||'Upload failed');}
    finally{setUploading(false);}
  }
  // Press-and-hold (like iMessage) opens the message menu. Scrolling or dragging cancels it.
  function startPress(e,msg){
    if(e.pointerType==='mouse'&&e.button!==0)return;
    cancelPress();
    press.current={x:e.clientX,y:e.clientY,timer:setTimeout(()=>{press.current=null;navigator.vibrate?.(12);setMenu(msg);},420)};
  }
  function movePress(e){const p=press.current;if(p&&Math.hypot(e.clientX-p.x,e.clientY-p.y)>10)cancelPress();}
  function cancelPress(){if(press.current){clearTimeout(press.current.timer);press.current=null;}}
  async function copyText(msg){try{await navigator.clipboard.writeText(msg.text||'');setStatus('Copied');setTimeout(()=>setStatus(''),1500);}catch{setStatus("Couldn't copy");}}
  function addEmoji(emoji){setText(t=>`${t}${emoji}`);setEmojiOpen(false);}

  if(!hasAccess)return <NoAccessPage><div style={{fontSize:'3rem'}}>🔒</div><h2>{noAccessTitle}</h2><p>{noAccessBody}</p></NoAccessPage>;

  return <Page className="chat-surface" $keyboardOpen={isKeyboardVisible} $embedded={embedded}>
    <Pinned>
    <Header>{direct?<HeaderRow>{onBack&&<BackBtn type="button" onClick={onBack} aria-label="Back to students">‹</BackBtn>}<PeerRow><span className="av">{peer?.photoURL?<img src={peer.photoURL} alt=""/>:initials(peer?.name)}{presence.isActive(peer?.uid)&&<Dot $on as="i" aria-label="Active now"/>}</span><div style={{minWidth:0}}><HeaderTitle>{icon} {title}</HeaderTitle><HeaderSub>{typing.length?'typing…':presence.isActive(peer?.uid)?'Active now':`Private chat with ${peer?.name||''}`}</HeaderSub></div></PeerRow><HeaderActions><IconBtn onClick={()=>setShowInfo(true)} title="Conversation details" aria-label="Conversation details">ⓘ</IconBtn></HeaderActions></HeaderRow>:<HeaderRow><TitleBtn type="button" onClick={()=>setPeopleOpen(o=>!o)} aria-expanded={peopleOpen} aria-haspopup="true" title="Who's in this chat"><HeaderTitle>{icon} {title}<Caret $open={peopleOpen} aria-hidden="true">▾</Caret></HeaderTitle><HeaderSub>{subtitleSuffix?`${subtitleSuffix} · `:''}{messages.length} messages{activeCount?` · ${activeCount} active now`:''}{typing.length?` · ${typing.map(x=>x.userName).join(', ')} typing…`:''}</HeaderSub></TitleBtn><HeaderActions><IconBtn onClick={()=>setShowInfo(true)} title="Conversation details" aria-label="Conversation details">ⓘ</IconBtn></HeaderActions></HeaderRow>}
    {peopleOpen&&<><Backdrop onClick={()=>setPeopleOpen(false)}/><People role="dialog" aria-label="People in this chat">
      <div className="top"><b>Everyone · {members.length}</b><small><Dot $on style={{display:'inline-block',width:8,height:8,marginRight:4,verticalAlign:'middle'}}/>{activeCount} active now · tap someone to @mention them</small><input placeholder="Find someone…" value={peopleFilter} onChange={e=>setPeopleFilter(e.target.value)} aria-label="Find someone"/></div>
      <ul>{people.map(p=><li key={p.uid}><Person type="button" onClick={()=>mentionFromList(p)} disabled={p.uid===myUid} title={presence.isActive(p.uid)?'Active now':'Not active'}><Dot $on={presence.isActive(p.uid)} aria-label={presence.isActive(p.uid)?'Active':'Not active'}/><span className="n"><b>{p.name}{p.uid===myUid?' (you)':''}</b><span>@{p.handle}</span></span>{p.isAdmin&&<span className="tag">Admin</span>}{p.uid!==myUid&&<span className="act">@ Mention</span>}</Person></li>)}</ul>
      {!people.length&&<div className="none">{members.length?'Nobody matches.':'Loading…'}</div>}
    </People></>}</Header>
    <ToolRow>{!direct&&<ChatToolbar onOpen={name=>openPanel(name)} dots={dots}/>}<input placeholder="🔍 Search messages…" aria-label="Search messages" value={search} onChange={e=>setSearch(e.target.value)}/></ToolRow>

    </Pinned>
    <MessagesArea>
    <Messages $embedded={embedded}>
      {displayed.length===0&&<EmptyState><span style={{fontSize:'2rem'}}>💬</span><span>{search?'No messages match your search.':'No messages yet — say hello!'}</span></EmptyState>}
      {displayed.map((msg,i)=>{const mine=msg.senderId===myUid;const prev=displayed[i-1];const showDate=!prev||dateLabel(prev.createdAt)!==dateLabel(msg.createdAt);const rs=reactionMap[msg.id]||[];const grouped=[...new Map(rs.map(r=>[r.emoji,r])).values()].map(r=>({emoji:r.emoji,count:rs.filter(x=>x.emoji===r.emoji).length,active:rs.some(x=>x.emoji===r.emoji&&x.userId===myUid)}));return <div key={msg.id}>
        {showDate&&<div style={{textAlign:'center',fontSize:'.7rem',color:'var(--text-muted)',margin:'.6rem'}}>{dateLabel(msg.createdAt)}</div>}
        {unreadMark?.id===msg.id&&<UnreadLine ref={lineRef} style={{scrollMarginTop:'1rem'}}>{unreadMark.count} unread message{unreadMark.count===1?'':'s'}</UnreadLine>}
        {msg.type==='system'?<div style={{display:'flex'}}><SystemLine type="button" onClick={()=>openPanel('board',{focus:msg.boardMessageId})}>📌 {msg.text} · View</SystemLine></div>:<Bubble $mine={mine} $fresh={Boolean(initialIds)&&!initialIds.has(msg.id)}>
          {!mine&&<AvatarDot>{initials(msg.senderName)}</AvatarDot>}
          <BubbleContent>
            {!mine&&<BubbleName>{msg.senderName}</BubbleName>}
            {msg.replyTo&&<ReplyPreview onClick={()=>document.getElementById(`message-${msg.replyTo.messageId}`)?.scrollIntoView({behavior:'smooth',block:'center'})}>↩️ {msg.replyTo.senderName}: {msg.replyTo.text}</ReplyPreview>}
            {editingId===msg.id?<div style={{display:'flex',gap:'.35rem'}}><input value={editText} onChange={e=>setEditText(e.target.value)} autoFocus style={{flex:1,padding:'.5rem',borderRadius:8,border:'1.5px solid var(--amber)'}}/><MiniBtn onClick={()=>handleEdit(msg)}>Save</MiniBtn><MiniBtn onClick={()=>setEditingId(null)}>✕</MiniBtn></div>:<BubbleText $mine={mine} $flash={flashId===msg.id} id={`message-${msg.id}`} onPointerDown={e=>startPress(e,msg)} onPointerMove={movePress} onPointerUp={cancelPress} onPointerLeave={cancelPress} onPointerCancel={cancelPress} onContextMenu={e=>{e.preventDefault();cancelPress();setMenu(msg);}}>{msg.attachments?.map((a,j)=>{const href=a.key?fileUrls[a.key]:a.url;const image=isImageUpload(a.name,a.type);if(href&&isVideoUpload(a.name,a.type))return <Media key={j} src={href} controls preload="metadata" playsInline onPointerDown={e=>e.stopPropagation()}/>;if(href&&isAudioUpload(a.name,a.type))return <Audio key={j} src={href} controls preload="metadata" onPointerDown={e=>e.stopPropagation()}/>;return image?(href?<a key={j} href={href} target="_blank" rel="noreferrer"><img src={href} alt={a.name} style={{maxWidth:'100%',maxHeight:260,borderRadius:10,display:'block',marginBottom:'.35rem'}}/></a>:<Attachment key={j} as="div">🖼️ <span>Loading image…</span></Attachment>):<Attachment key={j} href={href} target="_blank" rel="noreferrer" download={a.name} aria-disabled={!href}>📎 <span>{a.name}{a.size?` · ${formatSize(a.size)}`:''}</span></Attachment>;})}<MessageText text={msg.text} handles={handleSet} myHandle={myHandle} mine={mine}/>{msg.linkPreview&&<LinkCard preview={msg.linkPreview} mine={mine}/>}</BubbleText>}
            <Meta $mine={mine}><MetaText>{formatTime(msg.createdAt)}</MetaText>{msg.edited&&<Edited>(edited)</Edited>}{direct?mine&&msg.createdAt&&<MetaText style={{display:'inline-flex',alignItems:'center',gap:'.2rem'}}>{readersOf(msg).length?<><span style={{width:12,display:'inline-flex'}}><EyeIcon/></span>Seen</>:'Sent'}</MetaText>:msg.createdAt&&(()=>{const n=readersOf(msg).length;return <SeenBtn type="button" onClick={()=>setSeenFor(msg)} title={`Seen by ${n}`} aria-label={`Seen by ${n}`}><EyeIcon/>{n}</SeenBtn>;})()}{msg.pinned&&<MetaText>📌</MetaText>}</Meta>
            {grouped.length>0&&<Reactions $mine={mine}>{grouped.map(r=><Reaction key={r.emoji} $active={r.active} onClick={()=>toggleReaction(msg,r.emoji)}>{r.emoji} {r.count}</Reaction>)}</Reactions>}
          </BubbleContent>
        </Bubble>}
      </div>})}
      {typing.length>0&&<TypingBubble aria-label={`${typing.map(x=>x.userName).join(', ')} typing`}><span/><span/><span/></TypingBubble>}
      <div ref={bottomRef}/>
    </Messages>
    </MessagesArea>

    {menu&&(()=>{
      const msg=menu;const mine=msg.senderId===myUid;const own=(reactionMap[msg.id]||[]).find(r=>r.userId===myUid);const close=()=>setMenu(null);const stop=e=>e.stopPropagation();
      const act=fn=>()=>{close();fn();};
      return <MenuOverlay $mine={mine} onClick={close} role="dialog" aria-label="Message actions">
        <MenuReactions onClick={stop}>{QUICK_REACTIONS.map(e=><MenuReact key={e} $active={own?.emoji===e} onClick={act(()=>toggleReaction(msg,e))}>{e}</MenuReact>)}</MenuReactions>
        <MenuPreview onClick={stop}><BubbleText $mine={mine}>{msg.attachments?.length>0&&<div>📎 {msg.attachments.length} attachment{msg.attachments.length===1?'':'s'}</div>}{msg.text}</BubbleText></MenuPreview>
        <MenuList onClick={stop}>
          {!direct&&<MenuItem onClick={act(()=>startThread(msg))}>Thread <span>🧵</span></MenuItem>}
          {msg.text&&<MenuItem onClick={act(()=>copyText(msg))}>Copy <span>📋</span></MenuItem>}
          {mine&&msg.text&&<MenuItem onClick={act(()=>{setEditingId(msg.id);setEditText(msg.text||'');})}>Edit <span>✏️</span></MenuItem>}
          {isAdmin&&!direct&&<MenuItem onClick={act(()=>togglePin(msg))}>{msg.pinned?'Unpin from board':'Pin to board'} <span>📌</span></MenuItem>}
          {(mine||isAdmin)&&<MenuItem $danger onClick={act(()=>deleteMessage(msg))}>Delete <span>🗑️</span></MenuItem>}
        </MenuList>
      </MenuOverlay>;
    })()}

    <ComposerWrap $keyboardOpen={isKeyboardVisible} $embedded={embedded}>
      {attachments.length>0&&<div style={{padding:'.35rem 1rem',display:'flex',gap:'.35rem',overflowX:'auto'}}>{attachments.map((a,i)=><FileRow key={i}><span>📎 {a.name}</span><MiniBtn onClick={()=>setAttachments(x=>x.filter((_,j)=>j!==i))}>✕</MiniBtn></FileRow>)}</div>}
      {emojiOpen&&<Picker><Quick>{QUICK_REACTIONS.map(e=><EmojiBtn key={e} onClick={()=>addEmoji(e)}>{e}</EmojiBtn>)}</Quick><EmojiGrid>{COMMON_EMOJIS.map((e,i)=><EmojiBtn key={`${e}-${i}`} onClick={()=>addEmoji(e)}>{e}</EmojiBtn>)}</EmojiGrid></Picker>}
      {suggestions.length>0&&<Suggest role="listbox" aria-label="Mention someone">{suggestions.map((p,i)=><Person key={p.uid} type="button" role="option" aria-selected={i===mentionIdx} style={i===mentionIdx?{background:'var(--bg-secondary)'}:undefined} onMouseDown={e=>e.preventDefault()} onClick={()=>pickMention(p)}><Dot $on={presence.isActive(p.uid)}/><span className="n"><b>{p.name}</b><span>@{p.handle}</span></span></Person>)}</Suggest>}
      {!isAdmin&&<Hint>📎 You can share files here. Photos can only be sent by admins.</Hint>}
      <Status>{status}</Status>
      <Composer><ToolBtn onClick={()=>setEmojiOpen(x=>!x)} title="Emoji">😊</ToolBtn><ToolBtn onClick={()=>fileInput.current?.click()} title={isAdmin?'Attach files or photos':'Attach a file'} disabled={uploading}>📎</ToolBtn><input ref={fileInput} type="file" multiple hidden onChange={attachFiles} accept={isAdmin?undefined:'.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,.mp3,.m4a,.wav,.mp4,.mov'}/><TextArea ref={textRef} placeholder={direct?`Message ${(peer?.name||'').split(' ')[0]||''}…`:'Message everyone · @ to mention'} value={text} rows={1} onChange={onType} onBlur={()=>setTimeout(()=>setMention(null),150)} onKeyDown={e=>{if(suggestions.length){if(e.key==='ArrowDown'){e.preventDefault();setMentionIdx(i=>(i+1)%suggestions.length);return;}if(e.key==='ArrowUp'){e.preventDefault();setMentionIdx(i=>(i-1+suggestions.length)%suggestions.length);return;}if(e.key==='Enter'||e.key==='Tab'){e.preventDefault();pickMention(suggestions[Math.min(mentionIdx,suggestions.length-1)]);return;}if(e.key==='Escape'){setMention(null);return;}}if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();handleSend();}}}/><SendBtn onClick={handleSend} disabled={(!text.trim()&&!attachments.length)||sending}>➤</SendBtn></Composer>
    </ComposerWrap>

    {showInfo&&<Overlay onClick={()=>setShowInfo(false)}><Modal onClick={e=>e.stopPropagation()}><h3>Conversation details</h3><p style={{color:'var(--text-muted)',margin:'.3rem 0 1rem'}}>{title} · {messages.length} messages</p>{!direct&&<FileRow><span>📌 On the board</span><strong>{messages.filter(m=>m.pinned&&m.type!=='system').length}</strong></FileRow>}<FileRow><span>📎 Attachments</span><strong>{messages.reduce((n,m)=>n+(m.attachments?.length||0),0)}</strong></FileRow><button onClick={()=>setShowInfo(false)} style={{marginTop:'1rem',padding:'.65rem 1rem',borderRadius:10,border:0,background:'var(--amber)',color:'white'}}>Close</button></Modal></Overlay>}
    {seenFor&&(()=>{const ids=readersOf(seenFor).sort((a,b)=>(nameOf[a]||'').localeCompare(nameOf[b]||''));return <Overlay onClick={()=>setSeenFor(null)}><Modal onClick={e=>e.stopPropagation()} role="dialog" aria-label="Seen by"><h3 style={{margin:0,display:'flex',alignItems:'center',gap:'.4rem'}}><span style={{width:18,display:'inline-flex'}}><EyeIcon/></span>Seen by {ids.length}</h3><p style={{color:'var(--text-muted)',fontSize:'.8rem',margin:'.25rem 0 .6rem'}}>{seenFor.senderName} · {formatTime(seenFor.createdAt)}</p>{ids.length?ids.map(u=><FileRow key={u}><span style={{display:'flex',alignItems:'center',gap:'.5rem'}}><Dot $on={presence.isActive(u)}/>{nameOf[u]||'Member'}</span></FileRow>):<p style={{fontSize:'.85rem',color:'var(--text-muted)'}}>Nobody else has seen it yet.</p>}<button onClick={()=>setSeenFor(null)} style={{marginTop:'1rem',padding:'.65rem 1rem',borderRadius:10,border:0,background:'var(--amber)',color:'white'}}>Close</button></Modal></Overlay>;})()}
    {panel==='board'&&<BoardPanel messages={messages} isAdmin={isAdmin} onClose={closePanel} onShowInChat={showInChat} focusId={boardFocus}/>}
    {panel==='threads'&&<ThreadsPanel threads={threads} user={{uid:myUid,name:userProfile?.name}} isAdmin={isAdmin} openId={threadId} onOpenThread={setThreadId} onClose={closePanel}/>}
    {panel==='shared'&&<SharedPanel room={room} items={shared} user={{uid:myUid,name:userProfile?.name}} isAdmin={isAdmin} onClose={closePanel}/>}
  </Page>;
}

const NoAccessPage=styled.div`display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:calc(100vh - var(--topbar-height) - var(--bottomnav-height));padding:2rem 1.5rem;text-align:center;color:var(--text-muted);`;
