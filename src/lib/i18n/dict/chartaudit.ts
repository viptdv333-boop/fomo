import type { SectionDict } from "./types";

const rows: [string, string, string, string][] = [
  ["audit.macdUp", "Выше нуля, растёт", "Above zero, rising", "零线上方上升"],
  ["audit.macdDown", "Ниже нуля, снижается", "Below zero, falling", "零线下方下降"],
  ["audit.dayShort", "день", "day", "日"],
  ["audit.24h", "24ч", "24h", "24小时"],
  ["audit.active", "Активные индикаторы", "Active indicators", "已启用指标"],
  ["audit.add", "Добавить индикатор", "Add indicator", "添加指标"],
  ["audit.up", "Переместить выше", "Move up", "上移"],
  ["audit.down", "Переместить ниже", "Move down", "下移"],
  ["audit.empty", "На этом графике нет индикаторов", "No indicators on this chart", "此图表无指标"],
  ["audit.captions", "Названия линий на графике", "Line captions on chart", "图中线条名称"],
  ["audit.brand", "Логотип FOMO Spot", "FOMO Spot logo", "FOMO Spot 标志"],
  ["ind.p.customLevels", "Дополнительные уровни RSI (через запятую)", "Additional RSI levels (comma separated)", "其他 RSI 水平（逗号分隔）"],
  ["ind.p.rsiZones", "Заливка зон перекупленности / перепроданности", "Shade overbought / oversold zones", "超买/超卖区域填色"],
  ["ind.p.rsiOverbought", "Зона перекупленности", "Overbought zone", "超买区域"],
  ["ind.p.rsiOversold", "Зона перепроданности", "Oversold zone", "超卖区域"],
  ["ind.p.colorUpFalling", "Выше нуля, снижается", "Above zero, falling", "零线上方下降"],
  ["ind.p.colorDownRising", "Ниже нуля, растёт", "Below zero, rising", "零线下方上升"],
  ["audit.favHide", "Скрыть избранные инструменты рисования", "Hide favorite drawing tools", "隐藏收藏绘图工具"],
  ["audit.favShow", "Показать избранные инструменты рисования", "Show favorite drawing tools", "显示收藏绘图工具"],
  ["audit.compact", "Компактная панель", "Compact toolbar", "紧凑工具栏"],
  ["audit.columns", "Колонки списка наблюдения", "Watchlist columns", "自选列表列"],
  ["audit.price", "Цена", "Price", "价格"],
  ["audit.change", "Изменение за день", "Daily change", "日涨跌"],
  ["audit.percent", "Изменение за день, %", "Daily change, %", "日涨跌幅 %"],
  ["audit.spark", "Мини-график за 30 дневных свечей", "Sparkline: 30 daily bars", "迷你图：30根日K线"],
  ["audit.session", "Изменение за торговый день", "Trading-day change", "交易日涨跌"],
  ["audit.rolling24h", "Изменение за последние 24 часа", "Rolling 24-hour change", "过去24小时涨跌"],
  ["audit.groups", "Выбрать список наблюдения", "Select watchlist", "选择自选列表"],
  ["audit.groupColor", "Цвет списка", "List color", "列表颜色"],
  ["audit.lowerPane", "Нижняя панель", "Lower pane", "下方窗格"],
  ["audit.resizeLower", "Изменить высоту нижней панели", "Resize lower pane", "调整下方窗格高度"],
  ["audit.off", "Выключена", "Off", "关闭"],
];
const dict: SectionDict = { ru: {}, en: {}, cn: {} };
for (const [key, ru, en, cn] of rows) { dict.ru[key] = ru; dict.en[key] = en; dict.cn[key] = cn; }
export default dict;
