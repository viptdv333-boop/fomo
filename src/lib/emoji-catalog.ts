import moex from "./emoji-moex.generated.json";

export interface EmojiItem { value: string; name: string; category: string; src?: string; keywords?: string }
export interface EmojiCategory { key: string; ru: string; en: string; cn: string; icon: string }
export const EMOJI_CATEGORIES: EmojiCategory[] = [
  {key:"recent",ru:"Недавние",en:"Recent",cn:"最近",icon:"clock"},
  {key:"fomo",ru:"FOMO",en:"FOMO",cn:"FOMO",icon:":fomo-bull:"},
  {key:"moex",ru:"Биржевые",en:"Markets",cn:"市场",icon:":moex-sber:"},
  {key:"faces",ru:"Смайлики и люди",en:"Emoji & People",cn:"表情与人物",icon:"smile"},
  {key:"gestures",ru:"Жесты",en:"Gestures",cn:"手势",icon:"hand"},
  {key:"hearts",ru:"Сердца и символы",en:"Hearts & Symbols",cn:"爱心与符号",icon:"heart"},
  {key:"trading",ru:"Трейдинг",en:"Trading",cn:"交易",icon:"chart"},
  {key:"nature",ru:"Животные и природа",en:"Animals & Nature",cn:"动物与自然",icon:"leaf"},
  {key:"food",ru:"Еда и напитки",en:"Food & Drink",cn:"食物与饮料",icon:"cup"},
  {key:"objects",ru:"Вещи и увлечения",en:"Objects & Activities",cn:"物品与活动",icon:"star"},
  {key:"flags",ru:"Флаги",en:"Flags",cn:"旗帜",icon:"flag"},
];
export const QUICK_REACTIONS = [":fomo-bull:",":fomo-bear:",":fomo-rocket:",":fomo-diamond:",":fomo-profit:",":fomo-stop:","👍","❤️","😂","🔥","👎","😮",":moex-sber:",":moex-gazp:",":moex-lkoh:"];
const groups: Record<string,string> = {
faces:"😀 😃 😄 😁 😆 😅 🤣 😂 🙂 🙃 🫠 😉 😊 😇 🥰 😍 🤩 😘 😗 ☺️ 😚 😙 🥲 😋 😛 😜 🤪 😝 🤑 🤗 🤭 🫢 🫣 🤫 🤔 🫡 🤐 🤨 😐 😑 😶 🫥 😶‍🌫️ 😏 😒 🙄 😬 😮‍💨 🤥 🫨 🙂‍↔️ 🙂‍↕️ 😌 😔 😪 🤤 😴 😷 🤒 🤕 🤢 🤮 🤧 🥵 🥶 🥴 😵 😵‍💫 🤯 🤠 🥳 🥸 😎 🤓 🧐 😕 🫤 😟 🙁 ☹️ 😮 😯 😲 😳 🥺 🥹 😦 😧 😨 😰 😥 😢 😭 😱 😖 😣 😞 😓 😩 😫 🥱 😤 😡 😠 🤬 😈 👿 💀 ☠️ 💩 🤡 👹 👺 👻 👽 👾 🤖 😺 😸 😹 😻 😼 😽 🙀 😿 😾 👶 🧒 👦 👧 🧑 👨 👩 🧔 👴 👵 👮 🕵️ 👷 🧑‍💻 🧑‍🚀 🧑‍🎨 🧙 🧚 🧛 🧟 🧞 🧜",
gestures:"👋 🤚 🖐️ ✋ 🖖 🫱 🫲 🫳 🫴 🫷 🫸 👌 🤌 🤏 ✌️ 🤞 🫰 🤟 🤘 🤙 👈 👉 👆 🖕 👇 ☝️ 🫵 👍 👎 ✊ 👊 🤛 🤜 👏 🙌 🫶 👐 🤲 🤝 🙏 ✍️ 💅 🤳 💪 🦾 🦵 🦿 🦶 👂 🦻 👃 🧠 👀 👁️ 👅 👄 🫦 🫂 🗣️ 👤 👥 🏃 🚶 🧍 🧎 💃 🕺 🧘 🏋️ 🤸 🤹",
hearts:"❤️ 🩷 🧡 💛 💚 💙 🩵 💜 🤎 🖤 🩶 🤍 💔 ❤️‍🔥 ❤️‍🩹 ❣️ 💕 💞 💓 💗 💖 💘 💝 💟 ♥️ ♦️ ♣️ ♠️ ⭐ 🌟 ✨ ⚡ 🔥 💥 🎉 🎊 💯 ✅ ☑️ ✔️ ❌ ❎ ⚠️ ⛔ 🚫 ❗ ❕ ❓ ❔ ‼️ ⁉️ 🔴 🟠 🟡 🟢 🔵 🟣 ⚫ ⚪ 🟤 🟥 🟧 🟨 🟩 🟦 🟪 ⬛ ⬜ 🔺 🔻 🔶 🔷 🔸 🔹 🔘 🔲 🔳 ➕ ➖ ✖️ ➗ ♾️ 🔁 🔄 ⬆️ ⬇️ ⬅️ ➡️ ↗️ ↘️ ↔️ ↕️ ⏫ ⏬ ⏩ ⏪ ⏰ ⏳ ⌛ 🔔 🔕 📌 📍",
trading:"📈 📉 📊 💹 💰 💸 💵 💴 💶 💷 🪙 💳 🧾 🏦 🏧 💱 💲 🤑 🚀 🌕 💎 🐂 🐻 🐋 🦈 🎯 🏆 🥇 🥈 🥉 🛡️ ⚖️ 🧮 🔍 🔎 📝 📒 📚 📰 🗞️ 🖥️ 💻 📱 🛢️ ⛽ 🪙 🧲 ⛏️ ⚒️",
nature:"🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐻‍❄️ 🐨 🐯 🦁 🐮 🐷 🐽 🐸 🐵 🙈 🙉 🙊 🐒 🐔 🐧 🐦 🐤 🐣 🐥 🦆 🦅 🦉 🦇 🐺 🐗 🐴 🦄 🐝 🪱 🐛 🦋 🐌 🐞 🐜 🪰 🪲 🪳 🦟 🦗 🕷️ 🦂 🐢 🐍 🦎 🦖 🦕 🐙 🦑 🦐 🦞 🦀 🐡 🐠 🐟 🐬 🐳 🐋 🦈 🐊 🐆 🦓 🦍 🦧 🐘 🦛 🦏 🐪 🦒 🦘 🦬 🐂 🐄 🐎 🐖 🐏 🐑 🐐 🦌 🐕 🐩 🐈 🐓 🦃 🦚 🦜 🦢 🦩 🕊️ 🐇 🦝 🦨 🦡 🦫 🦦 🦥 🐁 🐀 🐿️ 🦔 🌵 🎄 🌲 🌳 🌴 🪵 🌱 🌿 ☘️ 🍀 🎍 🪴 🎋 🍃 🍂 🍁 🍄 🐚 🪨 🌾 💐 🌷 🌹 🥀 🪻 🪷 🌺 🌸 🌼 🌻 ☀️ 🌤️ ⛅ 🌥️ ☁️ 🌦️ 🌧️ ⛈️ 🌩️ 🌨️ ❄️ ☃️ ⛄ 🌬️ 💨 🌪️ 🌫️ 🌈 ☔ 💧 💦 🌊 🌍 🌎 🌏 🌙 🌞 🌝 🌚 🪐 💫 ☄️",
food:"🍏 🍎 🍐 🍊 🍋 🍋‍🟩 🍌 🍉 🍇 🍓 🫐 🍈 🍒 🍑 🥭 🍍 🥥 🥝 🍅 🍆 🥑 🥦 🫛 🥬 🥒 🌶️ 🫑 🌽 🥕 🫒 🧄 🧅 🥔 🍠 🫚 🥐 🥯 🍞 🥖 🥨 🧀 🥚 🍳 🧈 🥞 🧇 🥓 🥩 🍗 🍖 🦴 🌭 🍔 🍟 🍕 🫓 🥪 🥙 🧆 🌮 🌯 🫔 🥗 🥘 🫕 🥫 🍝 🍜 🍲 🍛 🍣 🍱 🥟 🦪 🍤 🍙 🍚 🍘 🍥 🥠 🥮 🍢 🍡 🍧 🍨 🍦 🥧 🧁 🍰 🎂 🍮 🍭 🍬 🍫 🍿 🍩 🍪 🌰 🥜 🫘 🍯 🥛 🫗 🍼 ☕ 🍵 🫖 🧃 🥤 🧋 🍶 🍺 🍻 🥂 🍷 🥃 🍸 🍹 🧉 🍾 🧊 🥄 🍴 🍽️ 🥢",
objects:"⚽ 🏀 🏈 ⚾ 🎾 🏐 🏉 🎱 🏓 🏸 🥅 🏒 🏑 🏏 ⛳ 🪁 🥊 🥋 🎽 🛹 🛼 🛷 ⛸️ 🥌 🎿 ⛷️ 🏂 🏄 🚣 🏊 🚴 🏎️ 🏍️ 🧗 🎮 🕹️ 🎲 ♟️ 🎰 🧩 🧸 🪅 🎨 🖌️ 🖍️ 🎭 🎪 🎤 🎧 🎼 🎹 🥁 🎷 🎺 🎸 🪕 🎻 🎬 🎞️ 📷 📸 📹 🎥 📺 📻 🕯️ 💡 🔦 🏮 🪔 🔑 🗝️ 🔒 🔓 🔐 🔏 🛠️ 🔨 🪓 🪚 🔧 🪛 🔩 ⚙️ 🧰 🪜 🧪 🧫 🧬 🔬 🔭 📡 💊 💉 🩺 🩹 🧯 🛒 🛍️ 🎁 🎈 🎀 🎗️ 📦 ✉️ 📧 📨 📩 🗳️ 📅 📆 🗓️ 📇 🗂️ 📁 📂 🖇️ 📎 ✂️ 📏 📐 🖊️ 🖋️ ✒️ 🔖 🏷️ 🧷 🪡 🧵 🧶 👓 🕶️ 🥽 👔 👕 👖 🧥 🧦 🧤 🧣 👑 💍 🚗 🚕 🚌 🚎 🏎️ 🚓 🚑 🚒 🚐 🛻 🚚 🚛 🚜 🛵 🚲 🛴 🚂 🚆 🚇 ✈️ 🛩️ 🚁 🚢 ⛵ 🛶 🗽 🗼 🏰 🏯 🏟️ 🏠 🏡 🏢 🏭 🏗️ 🏖️ 🏝️ 🏜️ 🏕️ ⛺ 🏔️ ⛰️ 🌋 🗻",
flags:"🇷🇺 🇺🇸 🇨🇳 🇭🇰 🇯🇵 🇬🇧 🇩🇪 🇮🇳 🇧🇷 🇨🇦 🇦🇺 🇰🇿 🇧🇾 🇦🇪 🇸🇦 🇹🇷 🇫🇷 🇮🇹 🇪🇸 🇨🇭 🇸🇬 🇰🇷 🇿🇦 🇲🇽 🇦🇷 🇮🇩 🇻🇳 🇹🇭 🇪🇬 🇿🇼 🏁 🚩 🎌 🏴 🏳️ 🏳️‍🌈 🏴‍☠️",
};
const unicodeNames:Record<string,string>={"😀":"улыбка smile grin happy","😊":"радость улыбка smile happy","😂":"смех до слёз laugh tears joy","🤣":"смешно хохот rofl laugh","😭":"слёзы плач cry sad","👍":"палец вверх нравится like thumb up","👎":"палец вниз дизлайк dislike thumb down","❤️":"любовь сердце love heart","🔥":"огонь fire hot","🚀":"ракета rocket moon","🤔":"думаю think","😮":"удивление surprise","🙏":"спасибо please thanks prayer","🎉":"праздник party","💯":"сто процентов hundred","💎":"бриллиант diamond","🐂":"бык bull long","🐻":"медведь bear short","📈":"рост chart bullish long","📉":"падение chart bearish short","☕":"кофе coffee","🇷🇺":"Россия Russia флаг","🇺🇸":"США USA флаг","✅":"готово done check","🤑":"деньги money rich","🥹":"слёзы радость трогательно happy tears","🥰":"влюблён любовь love","😎":"круто cool sunglasses","🤝":"рукопожатие handshake deal","🥳":"вечеринка party celebrate"};
const unicode=Object.entries(groups).flatMap(([category,s])=>s.split(" ").map(value=>({value,category,name:unicodeNames[value]??value,keywords:unicodeNames[value]})));
const fomoData=[
["bull","Бык · Лонг","bull long рост"],["bear","Медведь · Шорт","bear short падение"],["rocket","На Луну","rocket moon ракета"],["diamond","Алмазные руки","diamond hands hold держу"],
["paper","Бумажные руки","paper hands продал"],["profit","Тейк взят","profit take green прибыль"],["stop","Стоп сработал","stop loss red убыток"],["dip","Покупаю пролив","buy dip докупаю"],
["hodl","Держу","hodl hold держу"],["whale","Кит","whale крупняк"],["ath","Новый максимум","ath high рекорд"],["rekt","Ликвидирован","rekt liquidation слив"],
["coffee","Кофе и графики","coffee кофе"],["fire","Жарко","fire огонь"],["eyes","Наблюдаю","watch eyes смотрю"],["logo","FOMO","fomo логотип"],
];
const branded:EmojiItem[]=fomoData.map(([slug,name,keywords])=>({value:`:fomo-${slug}:`,name,keywords,category:"fomo",src:`/emoji/fomo/${slug}.svg`}));
const legacyNames:Record<string,string>={bitcoin:"Bitcoin BTC Биткоин",ethereum:"Ethereum ETH Эфириум",solana:"Solana SOL Солана",xrp:"XRP Ripple",bnb:"BNB Binance",dogecoin:"Dogecoin DOGE",cardano:"Cardano ADA",avalanche:"Avalanche AVAX",polkadot:"Polkadot DOT",chainlink:"Chainlink LINK",litecoin:"Litecoin LTC",polygon:"Polygon POL MATIC",toncoin:"Toncoin TON Тон",gold:"Золото GOLD XAU",silver:"Серебро SILV XAG",platinum:"Платина PLT XPT",palladium:"Палладий PLD XPD",copper:"Медь CU",oil:"Нефть Brent WTI BR",gas:"Природный газ NG",cocoa:"Какао COCOA",coffee:"Кофе COFFEE",wheat:"Пшеница WHEAT",sugar:"Сахар SUGAR",corn:"Кукуруза CORN",soy:"Соя SOY",gasoline:"Бензин",sberbank:"Сбербанк SBER",gazprom:"Газпром GAZP",lukoil:"ЛУКОЙЛ LKOH",yandex:"Яндекс YDEX",rosneft:"Роснефть ROSN",novatek:"Новатэк NVTK",polyus:"Полюс PLZL",magnit:"Магнит MGNT",vtb:"ВТБ VTBR",tinkoff:"Т-Технологии T TCSG",mts:"МТС MTSS",aeroflot:"Аэрофлот AFLT",alrosa:"Алроса ALRS",nlmk:"НЛМК NLMK",apple:"Apple AAPL",tesla:"Tesla TSLA",microsoft:"Microsoft MSFT",amazon:"Amazon AMZN",google:"Google GOOGL",nvidia:"NVIDIA NVDA",meta:"Meta META",netflix:"Netflix NFLX","moex-index":"Индекс Мосбиржи IMOEX","rts-index":"Индекс РТС RTS","sp500":"S&P 500","nasdaq100":"Nasdaq 100 NASD","usd-rub":"Доллар рубль USD RUB","cny-rub":"Юань рубль CNY RUB","eur-usd":"Евро доллар EUR USD"};
const legacySlugs=["bitcoin", "ethereum", "solana", "xrp", "bnb", "dogecoin", "cardano", "avalanche", "polkadot", "chainlink", "litecoin", "polygon", "toncoin", "sui-crypto", "pepe", "sberbank", "gazprom", "lukoil", "yandex", "rosneft", "norilsk-nickel", "novatek", "polyus", "magnit", "vtb", "tinkoff", "mts", "aeroflot", "alrosa", "nlmk", "apple", "tesla", "microsoft", "amazon", "google", "nvidia", "meta", "netflix", "amd", "intel", "jpmorgan", "berkshire", "visa", "coca-cola", "disney", "oil", "gas", "euro-gas", "cocoa", "wheat", "sugar", "corn", "soy", "coffee", "gasoline", "orange-juice", "gold", "silver", "platinum", "palladium", "copper", "moex-index", "rts-index", "sp500", "nasdaq100", "dow-jones", "russell2000", "hang-seng", "hscei", "dax40", "ftse100", "nikkei225", "usd-rub", "cny-rub", "eur-usd"];
export const CUSTOM_EMOJIS:EmojiItem[]=[...branded,...moex,...legacySlugs.map(slug=>({value:`:${slug}:`,name:legacyNames[slug]??slug,category:"moex",src:`/icons/instruments/${slug}.svg`,keywords:(legacyNames[slug]??"")+" "+slug.replace(/-/g," ")}))];
export const EMOJIS:EmojiItem[]=[...new Map([...CUSTOM_EMOJIS,...unicode].map(e=>[e.value,e])).values()];
const customByValue=new Map(CUSTOM_EMOJIS.map(e=>[e.value,e]));
export const CUSTOM_EMOJI_SLUGS:ReadonlySet<string>=new Set(CUSTOM_EMOJIS.map(e=>e.value.slice(1,-1)));
export function customEmoji(value:string):EmojiItem|undefined{return customByValue.get(value)}
export function emojiName(value:string):string{return customEmoji(value)?.name??unicodeNames[value]??value}
export function categoryName(category:EmojiCategory,locale:string):string{return locale==="en"?category.en:locale==="cn"?category.cn:category.ru}
const norm=(s:string)=>s.toLowerCase().replace(/ё/g,"е").replace(/[."«»'()]/g,"");
export function searchEmojis(query:string,stickers=false):EmojiItem[]{const q=norm(query.trim());return EMOJIS.filter(e=>(!stickers||e.category==="fomo"||e.category==="moex")&&(!q||norm(`${e.value} ${e.name} ${e.keywords??""} ${EMOJI_CATEGORIES.find(c=>c.key===e.category)?.ru??""}`).includes(q)))}
export function isAllowedReaction(value:unknown):value is string {
 if(typeof value!=="string"||value.length>80||!value) return false;
 if(customEmoji(value)) return true;
 return /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20E3]/u.test(value)&&/^(?:[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\uFE0F\u200D\u20E3\uFE0E0-9#*])+$/u.test(value)&&Array.from(value).length<=16;
}
export function splitCustomEmoji(text:string):{text:string;emoji?:EmojiItem}[]{return text.split(/(:[a-z0-9-]+:)/g).filter(Boolean).map(text=>({text,emoji:customEmoji(text)}))}
const esc=(s:string)=>s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
/** Escape user text, then tokenize URLs before shortcodes: nothing may inject tags or alter link attributes. */
export function emojiMessageHtml(text:string):string {
 const only=customEmoji(text.trim());
 return text.split(/(https?:\/\/[^\s<>"'\]]+)/g).map((part,i)=>{
  if(i%2){const trail=part.match(/[.,!?;:]+$/)?.[0]??"";const url=trail?part.slice(0,-trail.length):part;return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer nofollow" class="ac-link">${esc(url)}</a>${esc(trail)}`}
  return splitCustomEmoji(part).map(p=>p.emoji?`<img src="${p.emoji.src}" alt="${p.text}" title="${esc(p.emoji.name)}" data-emoji="${p.text}" class="ac-emo" style="display:inline-block;width:${only?72:26}px;height:${only?72:26}px;vertical-align:middle;object-fit:contain;margin:0 2px" />`:esc(p.text).replace(/@(\S+)/g,'<span class="ac-mention">@$1</span>')).join("")
 }).join("")
}
export const RECENT_EMOJI_KEY="fomo-emoji-recent-v1";
export function parseRecentEmojis(raw:string|null):string[]{try{const v=JSON.parse(raw??"[]");return Array.isArray(v)?[...new Set(v.filter(isAllowedReaction))].slice(0,40):[]}catch{return []}}
export function addRecentEmoji(recent:string[],value:string):string[]{return isAllowedReaction(value)?[value,...recent.filter(e=>e!==value)].slice(0,40):recent}

/** Fifteen visible choices plus the full-picker button; selected/recent values come first. */
export function quickReactions(recent:readonly string[]=[],selected:readonly string[]=[],fallback:readonly string[]=[]):string[]{return [...new Set([...selected,...recent,...QUICK_REACTIONS,...fallback].filter(isAllowedReaction))].slice(0,15)}
