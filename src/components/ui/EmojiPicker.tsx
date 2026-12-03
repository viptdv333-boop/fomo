"use client";
import {useEffect,useLayoutEffect,useRef,useState,type ReactNode} from "react";
import {createPortal} from "react-dom";
import {useT} from "@/lib/i18n/client";
import EmojiPanel,{EmojiCategoryIcon} from "./EmojiPanel";

export default function EmojiPicker({onSelect,align="left",reaction=false,selected=[],children,onOpenChange,className=""}:{onSelect:(emoji:string)=>void;align?:"left"|"right";reaction?:boolean;selected?:string[];children?:ReactNode;onOpenChange?:(open:boolean)=>void;className?:string}) {
 const {t}=useT();const [open,setOpen]=useState(false);const [pos,setPos]=useState({left:10,top:10});
 const trigger=useRef<HTMLButtonElement>(null),panel=useRef<HTMLDivElement>(null);
 const closeTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
 const fine=()=>window.matchMedia("(hover: hover) and (pointer: fine)").matches;
 const keep=()=>clearTimeout(closeTimer.current);
 const change=(value:boolean)=>{setOpen(value);onOpenChange?.(value)};
 const enter=()=>{keep();if(fine())change(true)};
 const leave=()=>{keep();if(fine())closeTimer.current=setTimeout(()=>{if(!panel.current?.contains(document.activeElement))change(false)},220)};
 useEffect(()=>()=>clearTimeout(closeTimer.current),[]);
 useLayoutEffect(()=>{
  if(!open)return;
  const place=()=>{const r=trigger.current?.getBoundingClientRect();if(!r)return;const width=Math.min(380,window.innerWidth-20);const height=panel.current?.getBoundingClientRect().height??Math.min(490,window.innerHeight*.65);const left=Math.max(10,Math.min(window.innerWidth-width-10,align==="right"?r.right-width:r.left));const top=Math.max(10,Math.min(window.innerHeight-height-10,r.top>height+16?r.top-height-8:r.bottom+8));setPos({left,top})};
  place();window.addEventListener("resize",place);return()=>window.removeEventListener("resize",place);
 },[open,align]);
 useEffect(()=>{
  if(!open)return;
  const click=(e:PointerEvent)=>{if(!panel.current?.contains(e.target as Node)&&!trigger.current?.contains(e.target as Node))change(false)};
  const key=(e:KeyboardEvent)=>{if(e.key==="Escape"){e.preventDefault();e.stopPropagation();change(false);trigger.current?.focus()}};
  document.addEventListener("pointerdown",click);document.addEventListener("keydown",key,true);
  return()=>{document.removeEventListener("pointerdown",click);document.removeEventListener("keydown",key,true)};
 },[open]);
 return <><button ref={trigger} type="button" className={`${reaction?"femoji-more":"femoji-trigger"} ${children==null?"femoji-smile":""} ${className}`} title={t("common.emoji.title")} aria-label={t("common.emoji.title")} aria-haspopup="dialog" aria-expanded={open} onPointerEnter={enter} onPointerLeave={leave} onMouseDown={e=>e.preventDefault()} onClick={()=>change(fine()?true:!open)}>{children??<EmojiCategoryIcon name="smile"/>}</button>
 {open&&createPortal(<div ref={panel} onPointerEnter={keep} onPointerLeave={leave} className="femoji-popup" role="dialog" aria-label={t("common.emoji.title")} style={pos}><EmojiPanel reaction={reaction} selected={selected} onSelect={value=>{onSelect(value);change(false)}}/></div>,document.body)}</>;
}
