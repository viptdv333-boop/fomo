export const SELECTED_ROWS: [string, string, string, string][] = [];
const add = (key: string, ru: string, en: string, cn: string) => SELECTED_ROWS.push([key, ru, en, cn]);
const reference = [
  ['saveDefault', 'Сохранить по умолчанию', 'Save as default', '保存为默认'], ['defaultsError', 'Не удалось сохранить настройки по умолчанию', 'Could not save defaults', '无法保存默认设置'],
  ['overboughtBackground', 'Фон перекупленности', 'Overbought background', '超买背景'], ['oversoldBackground', 'Фон перепроданности', 'Oversold background', '超卖背景'],
  ['moonBackground', 'Фон', 'Background', '背景'], ['middleBackground', 'Фон средней области', 'Middle Background', '中部背景'],
  ['inputs', 'Аргументы', 'Inputs', '输入'], ['style', 'Стиль', 'Style', '样式'], ['visibility', 'Видимость', 'Visibility', '可见性'],
  ['calculation', 'Расчёт', 'Calculation', '计算'], ['inputValues', 'Значения аргументов', 'Input values', '输入值'], ['inputsStatus', 'Аргументы в строке состояния', 'Inputs in status line', '状态栏中的输入'],
  ['outputValues', 'Выходные значения', 'Output values', '输出值'], ['precision', 'Точность', 'Precision', '精度'], ['default', 'По умолчанию', 'Default', '默认'],
  ['scaleLabels', 'Метки на шкале цен', 'Labels on price scale', '价格刻度上的标签'], ['statusValues', 'Значения в строке состояния', 'Values in status line', '状态栏中的值'],
  ['background', 'Фон уровней', 'Hlines Background', '水平线背景'], ['overboughtGradient', 'Градиент перекупленности', 'Overbought Gradient Fill', '超买渐变填充'], ['oversoldGradient', 'Градиент перепроданности', 'Oversold Gradient Fill', '超卖渐变填充'],
  ['lineOptions', 'Параметры линии', 'Line options', '线条选项'], ['thickness', 'Толщина', 'Thickness', '粗细'], ['lineStyle', 'Стиль линии', 'Line style', '线条样式'], ['plotType', 'Тип отображения', 'Plot type', '绘图类型'],
  ['close', 'Закрыть', 'Close', '关闭'], ['cancel', 'Отмена', 'Cancel', '取消'], ['ok', 'Ок', 'Ok', '确定'], ['defaults', 'По умолчанию', 'Defaults', '默认值'], ['reset', 'Сбросить настройки', 'Reset settings', '重置设置'],
  ['seconds', 'Секунды', 'Seconds', '秒'], ['minutes', 'Минуты', 'Minutes', '分钟'], ['hours', 'Часы', 'Hours', '小时'], ['days', 'Дни', 'Days', '天'], ['weeks', 'Недели', 'Weeks', '周'], ['months', 'Месяцы', 'Months', '月'], ['from', 'От', 'From', '从'], ['to', 'До', 'To', '至'],
  ['marker_NewMoon', 'Новолуние', 'New Moon', '新月'], ['marker_FullMoon', 'Полнолуние', 'Full Moon', '满月'], ['marker_Long', 'Покупка', 'Long', '做多'], ['marker_Short', 'Продажа', 'Short', '做空'],
  ['markerShape', 'Форма', 'Shape', '形状'], ['location', 'Расположение', 'Location', '位置'], ['size', 'Размер', 'Size', '大小'],
  ['size_1', 'Крошечный', 'Tiny', '极小'], ['size_2', 'Маленький', 'Small', '小'], ['size_3', 'Обычный', 'Normal', '正常'], ['size_4', 'Большой', 'Large', '大'], ['size_5', 'Огромный', 'Huge', '极大'],
  ['location_abovebar', 'Над баром', 'Above bar', 'K线上方'], ['location_belowbar', 'Под баром', 'Below bar', 'K线下方'], ['location_top', 'Сверху', 'Top', '顶部'], ['location_bottom', 'Снизу', 'Bottom', '底部'], ['location_absolute', 'По цене', 'Absolute', '绝对位置'],
];
for (const [id, ru, en, cn] of reference) add(`ind.ref.${id}`, ru, en, cn);
for (const [id, ru, en, cn] of [
  ['line', 'Линия', 'Line', '线'], ['linebreak', 'Линия с разрывами', 'Line with breaks', '带间断线'], ['step', 'Ступенчатая линия', 'Step line', '阶梯线'], ['stepbreak', 'Ступенчатая с разрывами', 'Step line with breaks', '带间断阶梯线'], ['stepdiamonds', 'Ступенчатая с ромбами', 'Step line with diamonds', '带菱形阶梯线'], ['histogram', 'Гистограмма', 'Histogram', '直方图'], ['cross', 'Крестики', 'Cross', '十字'], ['area', 'Область', 'Area', '面积图'], ['areabreak', 'Область с разрывами', 'Area with breaks', '带间断面积图'], ['columns', 'Столбцы', 'Columns', '柱状图'], ['circles', 'Кружки', 'Circles', '圆点'],
]) add(`ind.ref.shape_${id}`, ru, en, cn);
for (const [id, ru, en, cn] of [
  ['circle', 'Круг', 'Circle', '圆形'], ['square', 'Квадрат', 'Square', '正方形'], ['diamond', 'Ромб', 'Diamond', '菱形'], ['triangleup', 'Треугольник вверх', 'Triangle up', '上三角'], ['triangledown', 'Треугольник вниз', 'Triangle down', '下三角'], ['cross', 'Крест', 'Cross', '十字'], ['xcross', 'Косой крест', 'X-cross', '叉号'], ['arrowup', 'Стрелка вверх', 'Arrow up', '上箭头'], ['arrowdown', 'Стрелка вниз', 'Arrow down', '下箭头'],
]) add(`ind.ref.markerShape_${id}`, ru, en, cn);
const indicators = [
  ['adl', 'Накопление/распределение (ADL)', 'Accumulation/distribution', '累积/派发线', 'Накопленная линия денежного потока по положению закрытия в диапазоне свечи', 'Cumulative money flow from the close within each candle range', '根据收盘价在K线范围内的位置累计资金流'],
  ['auto_key_levels', 'Поддержки и сопротивления', 'Support and resistance', '支撑与阻力', 'Горизонтальные уровни по подтверждённым ценовым разворотам и повторным касаниям. Работает на свечах графика без объёмов', 'Horizontal levels from confirmed price turns and repeated touches, using chart candles without volume', '根据已确认的价格反转和重复触及绘制水平价位，无需成交量'],
  ['auto_pitchfork', 'Автоматические вилы Эндрюса', 'Auto pitchfork', '自动安德鲁分叉线', 'Четыре типа вил по подтверждённым точкам ZigZag, уровни и заливка', 'Four pitchfork types from confirmed ZigZag points, with levels and fills', '根据已确认的ZigZag点绘制四种分叉线及填充'],
  ['auto_trendlines', 'Автоматические трендовые линии', 'Auto trendlines', '自动趋势线', 'Поддержка и сопротивление по крупным и малым ZigZag на последних 5000 барах', 'Support/resistance from large and small ZigZags over the last 5000 bars', '根据最近5000根K线的大小ZigZag绘制支撑阻力'],
  ['adr', 'Средний диапазон (ADR)', 'Average daily range (ADR)', '平均日内波幅', 'SMA разности High − Low за выбранный период и таймфрейм; без гэпов ATR', 'SMA of High minus Low on the chosen calculation timeframe', '所选计算周期内最高价减最低价的简单移动平均'],
  ['bb_percent', 'Полосы Боллинджера %b', 'Bollinger Bands %b', '布林带百分比', 'Положение источника внутри полос: (цена − нижняя) / (верхняя − нижняя)', 'Position within Bollinger Bands: (source − lower) / (upper − lower)', '价格在布林带上下轨之间的相对位置'],
  ['chaikin', 'Осциллятор Чайкина', 'Chaikin oscillator', '蔡金摆动指标', 'Разность быстрой и медленной EMA линии ADL', 'Fast EMA minus slow EMA of the Accumulation/Distribution line', '累积派发线的快慢指数均线之差'],
  ['cvi', 'Кумулятивный индекс объёма (CVI)', 'Cumulative volume index (CVI)', '累计成交量指数', 'Объёмы растущих минус падающих акций всего рынка. Подключены завершённые дни MOEX TQBR, текущий состав акций и расписок; фонды исключены. База — начало загруженной истории', 'Market-wide advancing minus declining share volume. Completed MOEX TQBR days, current shares/receipts universe; funds excluded. Starts at the loaded history boundary', '全市场上涨与下跌股票成交量之差；支持MOEX TQBR已完成交易日，使用当前股票和存托凭证列表，排除基金，从已加载历史开始累计'],
  ['moon_phases', 'Фазы Луны', 'Moon phases', '月相', 'Модель TradingView: новолуния над свечой, полнолуния под свечой, фон растущей и убывающей Луны', 'TradingView lunar model: new moons above bars, full moons below bars, waxing/waning background', 'TradingView月相模型：新月在K线上方，满月在下方，显示月相背景'],
  ['movingavg_cross', 'MovingAvg Cross · стратегия', 'MovingAvg Cross · strategy', '均线交叉策略', 'Сигналы после подтверждённых закрытий выше/ниже SMA; исполнение на открытии следующей свечи. Реальные заявки не отправляются', 'Confirmed closes above/below SMA; markers at the next candle open. Does not submit real orders', '连续确认收盘价高于或低于SMA后，在下一根开盘标记；不发送真实订单'],
  ['smi', 'Стохастический индекс импульса (SMI)', 'Stochastic momentum index (SMI)', '随机动量指标', 'Дважды сглаженное отклонение закрытия от середины диапазона и сигнальная EMA', 'Double-smoothed close displacement from range midpoint and signal EMA', '收盘价偏离区间中点的双重平滑及信号均线'],
  ['tema', 'Тройная EMA (TEMA)', 'Triple exponential moving average (TEMA)', '三重指数移动平均', '3 × EMA − 3 × EMA(EMA) + EMA(EMA(EMA))', '3 × EMA − 3 × EMA(EMA) + EMA(EMA(EMA))', '3×EMA−3×双重EMA+三重EMA'],
  ['tsi', 'Индекс истинной силы (TSI)', 'True strength index (TSI)', '真实强弱指标', 'Отношение двойной EMA изменения цены к двойной EMA абсолютного изменения, ×100', 'Double-smoothed price change divided by double-smoothed absolute change, ×100', '价格变化与绝对变化双重平滑值之比乘100'],
  ['alligator', 'Аллигатор Вильямса', 'Williams alligator', '威廉鳄鱼线', 'Три SMMA по HL2 с независимыми периодами и сдвигами: челюсть, зубы, губы', 'Three HL2 SMMAs with independent lengths and forward offsets: jaw, teeth, lips', 'HL2的三条平滑均线，可分别设置周期和偏移：颚、齿、唇'],
];
for (const [id, ru, en, cn, dr, de, dc] of indicators) { add(`ind.${id}.name`, ru, en, cn); add(`ind.${id}.desc`, dr, de, dc); }
const params = [
  ['srLookback', 'Глубина поиска, свечей', 'Lookback, candles', '回看K线数'], ['srStrength', 'Чувствительность, свечей', 'Sensitivity, candles', '灵敏度K线数'],
  ['srMinTouches', 'Минимум отдельных касаний', 'Minimum separate tests', '最少独立测试次数'], ['srZoneAtr', 'Объединение близких цен', 'Price grouping distance', '相近价格合并距离'], ['srReactionAtr', 'Минимальный отскок цены', 'Minimum price reaction', '最小价格反弹'], ['srMaxLevels', 'Зон с каждой стороны', 'Zones on each side', '每侧区域数量'],
  ['srShowSupport', 'Показывать поддержки', 'Show support', '显示支撑'], ['srShowResistance', 'Показывать сопротивления', 'Show resistance', '显示阻力'], ['srShowLabels', 'Подписывать цену и касания', 'Label price and tests', '标注价格和测试次数'], ['srShowZones', 'Подсвечивать зоны на графике', 'Shade price zones', '填充价格区域'],
  ['srColorSupport', 'Цвет поддержек', 'Support color', '支撑颜色'], ['srColorResistance', 'Цвет сопротивлений', 'Resistance color', '阻力颜色'], ['srLineWidth', 'Толщина линий', 'Line thickness', '线条粗细'],
  ['calcTimeframe', 'Таймфрейм', 'Timeframe', '时间周期'], ['waitClose', 'Дождаться закрытия таймфрейма', 'Wait for timeframe closes', '等待周期收盘'],
  ['stdDev', 'Стандартное отклонение', 'StdDev', '标准差'], ['fastLength', 'Быстрый период', 'Fast Length', '快速周期'], ['slowLength', 'Медленный период', 'Slow Length', '慢速周期'],
  ['longLength', 'Длинный период', 'Long Length', '长周期'], ['shortLength', 'Короткий период', 'Short Length', '短周期'], ['signalLength', 'Сигнальный период', 'Signal Length', '信号周期'],
  ['smiK', 'Период %K', '%K Length', '%K周期'], ['smiD', 'Период %D', '%D Length', '%D周期'], ['smiEma', 'Период EMA', 'EMA Length', 'EMA周期'], ['smiGradient', 'Градиент перекупленности/перепроданности', 'Overbought/oversold gradient fills', '超买超卖渐变填充'],
  ['jawLength', 'Период челюсти', 'Jaw Length', '颚周期'], ['teethLength', 'Период зубов', 'Teeth Length', '齿周期'], ['lipsLength', 'Период губ', 'Lips Length', '唇周期'],
  ['jawOffset', 'Смещение челюсти', 'Jaw Offset', '颚偏移'], ['teethOffset', 'Смещение зубов', 'Teeth Offset', '齿偏移'], ['lipsOffset', 'Смещение губ', 'Lips Offset', '唇偏移'],
  ['colorJaw', 'Челюсть', 'Jaw', '颚'], ['colorTeeth', 'Зубы', 'Teeth', '齿'], ['colorLips', 'Губы', 'Lips', '唇'], ['confirmBars', 'Баров подтверждения', 'Confirm bars', '确认K线数'], ['showSignals', 'Сделки стратегии', 'Strategy trades', '策略交易'],
  ['colorLong', 'Покупка', 'Long', '做多'], ['colorShort', 'Продажа', 'Short', '做空'], ['colorWaxing', 'Растущая Луна', 'Waxing Moon', '盈月'], ['colorWaning', 'Убывающая Луна', 'Waning Moon', '亏月'],
  ['forkDepth', 'Глубина', 'Depth', '深度'], ['forkType', 'Тип', 'Type', '类型'], ['forkTransparency', 'Прозрачность фона', 'Background Transparency', '背景透明度'], ['forkExtendLeft', 'Продлить влево', 'Extend left', '向左延伸'],
  ['forkMedianColor', 'Срединная линия', 'Median line', '中线'], ['forkMedianWidth', 'Толщина срединной линии', 'Median line width', '中线宽度'], ['forkMedianStyle', 'Стиль срединной линии', 'Median line style', '中线样式'],
  ['barsBreakout', 'Баров для пробоя', 'Bars to Breakout', '突破K线数'], ['trendSize', 'Размер линий', 'Line Size', '线段大小'], ['showPivots', 'Показать пивоты', 'Show Pivots', '显示枢轴点'], ['colorSupport', 'Поддержка', 'Support', '支撑'], ['colorResistance', 'Сопротивление', 'Resistance', '阻力'],
  ['keyAnchor', 'Якорь', 'Anchor', '锚点'], ['keyCustomLength', 'Количество периодов', 'Period count', '周期数量'], ['keyCustomUnit', 'Период', 'Period', '周期'], ['keyStart', 'Начало уровней', 'Levels start from', '价位起点'], ['breadthExchange', 'Биржа', 'Exchange', '交易所'],
];
for (const [id, ru, en, cn] of params) add(`ind.p.${id}`, ru, en, cn);
for (const [id, ru, en, cn] of [
  ['explanation', 'Показывает зоны, от которых цена отскочила минимум два раза после отдельных возвратов. Близкие цены объединяются с учётом колебаний инструмента. Два закрытия за дальней границей убирают пробитую зону. Новая реакция учитывается только после закрытия свечей подтверждения.', 'Shows areas defended at least twice on separate visits. Nearby prices are grouped using market volatility. Two closes beyond the far edge remove a broken area. Reactions require closed confirmation candles.', '仅显示价格独立返回并反弹至少两次的区域。根据波动幅度合并相近价格。远端边界外连续两根收盘会使区域失效。反应仅在确认K线收盘后计入。'],
  ['show', 'Что показывать на графике', 'What to show on the chart', '图表显示内容'], ['loading', 'Расчёт по свечам графика…', 'Calculating from chart candles…', '正在根据图表K线计算…'],
  ['support', 'Поддержка', 'Support', '支撑'], ['resistance', 'Сопротивление', 'Resistance', '阻力'],
  ['help.srLookback', 'Сколько последних закрытых свечей просматривать. Больше свечей — больше истории для поиска.', 'How many recent closed candles to search. More candles include more history.', '搜索最近多少根已收盘K线；数量越大，历史范围越广。'],
  ['help.srStrength', 'Свечей слева и справа от разворота. Меньше — больше мелких уровней; больше — только выраженные развороты, с более поздним подтверждением.', 'Candles on each side of a turn. Lower values find smaller turns; higher values confirm larger turns later.', '反转左右两侧的K线数；较小值识别更多细小反转，较大值确认更明显的反转且更晚。'],
  ['help.srMinTouches', 'Не меньше двух отдельных возвратов с отскоком. Соседние свечи одной остановки цены не считаются отдельными касаниями.', 'At least two separate visits followed by a reaction. Adjacent candles in one pause are not counted as separate tests.', '至少两次独立返回并反弹；一次停顿中的相邻K线不计为独立测试。'],
  ['help.srZoneAtr', 'Расстояние объединения в долях среднего истинного диапазона свечи (ATR за 14 свечей). 0,35 означает 35% этого диапазона. Больше — более широкие зоны, меньше — более точные цены.', 'Grouping distance in units of the 14-candle average true range (ATR). 0.35 means 35% of that range. Higher values create wider areas.', '合并距离以14根K线平均真实波幅（ATR）为单位，0.35表示其35%；数值越大，区域越宽。'],
  ['help.srReactionAtr', 'Минимальное движение от зоны в единицах ATR. Значение 1 требует отскока примерно на один средний истинный диапазон свечи и отсеивает мелкие колебания.', 'Minimum departure in ATR units. A value of 1 requires a reaction of about one average true range and excludes small fluctuations.', '最小离开幅度以ATR为单位，1要求约一个平均真实波幅的反弹，并过滤微小波动。'],
  ['help.srMaxLevels', 'Максимум зон с каждой стороны. В приоритете повторные сильные реакции и свежие касания; соседние дубли и зоны дальше 12 ATR от цены исключаются.', 'Maximum areas per side. Repeated strong reactions and recent tests rank first. Nearby duplicates and areas more than 12 ATR from price are excluded.', '每侧最多区域数，优先考虑多次明显反应和近期测试，排除相邻重复区域及距离价格超过12 ATR的区域。'],
]) add(`ind.sr.${id}`, ru, en, cn);
const options = [
  ['chart', 'График', 'Chart', '图表'], ['original', 'Оригинальные', 'Original', '原始'], ['schiff', 'Шиффа', 'Schiff', '希夫'], ['modified', 'Модифицированные Шиффа', 'Modified Schiff', '改良希夫'], ['inside', 'Внутренние', 'Inside', '内部分叉'],
  ['solid', 'Сплошная', 'Solid', '实线'], ['dashed', 'Штриховая', 'Dashed', '虚线'], ['dotted', 'Пунктирная', 'Dotted', '点线'], ['small', 'Малые', 'Small', '小'], ['large', 'Крупные', 'Large', '大'], ['both', 'Оба', 'Both', '全部'],
  ['custom', 'Произвольный', 'Custom', '自定义'], ['earnings', 'Отчётность', 'Earnings', '财报'], ['splits', 'Сплит', 'Split', '拆股'], ['dividends', 'Дивиденды', 'Dividends', '股息'], ['day', 'День', 'Day', '日'], ['week', 'Неделя', 'Week', '周'], ['month', 'Месяц', 'Month', '月'],
  ['period', 'Начало периода', 'Period start', '周期开始'], ['current', 'Текущая свеча', 'Current bar', '当前K线'],
  ['calculation', 'Расчёт', 'Calculation', '计算'], ['currentGroup', 'Текущие', 'Current', '当前'], ['previousGroup', 'Предыдущие', 'Previous', '前期'], ['customGroup', 'Произвольные', 'Custom', '自定义'], ['commonGroup', 'Общие', 'Common', '通用'],
  ['zero', 'Ноль', 'Zero', '零线'], ['overbought', 'Перекупленность', 'Overbought', '超买'], ['middle', 'Средняя линия', 'Middle line', '中线'], ['oversold', 'Перепроданность', 'Oversold', '超卖'],
];
for (const [id, ru, en, cn] of options) add(`ind.sel.${id}`, ru, en, cn);
for (const [id, ru, en, cn] of [['1', '1 мин', '1 minute', '1分钟'], ['5', '5 мин', '5 minutes', '5分钟'], ['15', '15 мин', '15 minutes', '15分钟'], ['30', '30 мин', '30 minutes', '30分钟'], ['60', '1 ч', '1 hour', '1小时'], ['240', '4 ч', '4 hours', '4小时'], ['D', '1 день', '1 day', '1日'], ['W', '1 неделя', '1 week', '1周'], ['M', '1 месяц', '1 month', '1月']]) add(`ind.sel.${id}`, ru, en, cn);
for (const exchange of ['MOEX', 'NYSE', 'NASDAQ', 'AMEX', 'ARCX', 'US Total', 'DJ']) add(`ind.sel.${exchange}`, exchange, exchange, exchange);
for (const [tag, ru, en, cn] of [['d', 'Д', 'D', '日'], ['w', 'Н', 'W', '周'], ['m', 'М', 'M', '月'], ['pd', 'Пред. Д', 'Prev D', '前日'], ['pw', 'Пред. Н', 'Prev W', '前周'], ['pm', 'Пред. М', 'Prev M', '前月'], ['custom', 'Свои', 'Custom', '自定义']]) {
  add(`ind.sel.period_${tag}`, ru, en, cn);
  add(`ind.p.keyOn_${tag}`, ru, en, cn); add(`ind.p.keyColor_${tag}`, `Цвет ${ru}`, `${en} color`, `${cn}颜色`);
  for (const level of ['POC', 'VAL', 'VAH', 'OHLC']) add(`ind.p.key${level}_${tag}`, `${ru} ${level}`, `${en} ${level}`, `${cn} ${level}`);
}
for (let i = 0; i < 9; i++) {
  for (const [key, ru, en, cn] of [['On', 'Показать уровень', 'Show level', '显示价位'], ['Ratio', 'Коэффициент', 'Ratio', '比例'], ['Color', 'Цвет', 'Color', '颜色'], ['Width', 'Толщина', 'Width', '宽度'], ['Style', 'Стиль', 'Style', '样式']]) add(`ind.p.fork${key}${i}`, `${ru} ${i + 1}`, `${en} ${i + 1}`, `${cn} ${i + 1}`);
}
for (const [key, ru, en, cn] of [
  ['lowerTf', 'Расчётный таймфрейм должен быть не меньше таймфрейма графика', 'Calculation timeframe must not be lower than the chart timeframe', '计算周期不能低于图表周期'],
  ['noVolume', 'Для расчёта нет данных об объёме', 'Volume data is unavailable for this calculation', '没有可用于计算的成交量数据'],
  ['breadthUnavailable', 'Рыночные объёмы временно недоступны', 'Market breadth volumes are temporarily unavailable', '市场宽度成交量暂不可用'],
  ['breadthDaily', 'CVI использует дневные объёмы рынка MOEX; выберите дневной или меньший таймфрейм', 'CVI uses daily MOEX market volumes; select daily or a lower chart timeframe', 'CVI使用MOEX日成交量，请选择日线或更低周期'],
  ['breadthExchangeUnavailable', 'Объёмы растущих и падающих акций этой биржи не подключены. Доступна MOEX', 'Advancing/declining volume for this exchange is not connected. MOEX is available', '尚未接入该交易所的涨跌成交量，可使用MOEX'],
  ['eventsUnavailable', 'Для якоря по отчётности, дивидендам или сплитам нужны данные корпоративных событий', 'Earnings/dividends/splits anchors require corporate-event data', '财报、股息和拆股锚点需要公司事件数据'],
  ['partialPeriod', 'Недостаточно младших свечей для полного периода', 'Not enough lower-timeframe candles for the complete period', '低周期K线不足以覆盖完整周期'],
  ['moonTf', 'Фазы Луны не поддерживают месячный таймфрейм', 'Moon phases do not support monthly timeframes', '月相不支持月线周期'],
]) add(`ind.selected.${key}`, ru, en, cn);
