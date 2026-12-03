/** Explicit content edits, never updatedAt (which also moves on views and votes). */
export interface IdeaRecency { id: string; createdAt: Date | string; editedAt?: Date | string | null; isPinned?: boolean; pinnedAt?: Date | string | null }
const time=(value:Date|string|null|undefined)=>value?new Date(value).getTime():0;
export function ideaActivityTime(idea:IdeaRecency):number {return Math.max(time(idea.createdAt),time(idea.editedAt));}
export function compareIdeaRecency(a:IdeaRecency,b:IdeaRecency):number {
  const pin=Number(!!b.isPinned)-Number(!!a.isPinned);if(pin)return pin;
  const ap=a.pinnedAt?time(a.pinnedAt):Infinity,bp=b.pinnedAt?time(b.pinnedAt):Infinity;
  if(ap!==bp)return bp-ap;
  return ideaActivityTime(b)-ideaActivityTime(a)||time(b.createdAt)-time(a.createdAt)||b.id.localeCompare(a.id);
}
export function recentIdeaIds(created:IdeaRecency[],edited:IdeaRecency[],skip:number,take:number):string[] {
  const all=new Map([...created,...edited].map(i=>[i.id,i]));
  return [...all.values()].sort(compareIdeaRecency).slice(skip,skip+take).map(i=>i.id);
}
