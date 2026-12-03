import help from "@/lib/i18n/dict/help";
import { HELP_COUNTS, HELP_SECTIONS } from "@/lib/help-structure";
import { MAX_CHARTS, MAX_WINDOWS } from "@/lib/chart/windows-layout";

export interface KnowledgeBlock { heading?: string; text: string; kind?: "step" | "note" }
export interface KnowledgeDoc { id: string; title: string; parent?: string; blocks: KnowledgeBlock[] }
type Copy = readonly [string,string,string];
const L = (locale:string,copy:Copy) => copy[locale === "en" ? 1 : locale === "cn" ? 2 : 0];

/** Existing translated help is reused, with task-based terminal guides for the current UI. Loaded only when the knowledge modal opens. */
export function knowledgeDocuments(locale:string, terminalOnly:boolean):KnowledgeDoc[] {
  const dict=help[locale as "ru"|"en"|"cn"]??help.ru;
  const docs:KnowledgeDoc[]=[];
  const add=(id:string,title:Copy,paragraphs:Copy[],parent?:string)=>docs.push({id,title:L(locale,title),parent,blocks:paragraphs.map(p=>({text:L(locale,p)}))});
  add("general",["С чего начать","Getting started","入门"],[
    ["FOMO Spot и FOMO Terminal — связанные сайты с общим аккаунтом. Первый объединяет сообщество и терминал, второй сосредоточен на графиках и инструментах анализа.","FOMO Spot and FOMO Terminal are linked sites sharing one account. The former combines the community and terminal; the latter focuses on charts and analysis tools.","FOMO Spot 和 FOMO Terminal 是共享同一账户的关联网站。前者结合社区与终端，后者专注图表和分析工具。"],
    ["Войдите в свой аккаунт, выберите инструмент в списке наблюдения или через поиск, затем задайте таймфрейм. Для работы с несколькими графиками используйте «Окно» и «Раскладка».","Sign in, pick an instrument from a watchlist or search, then choose a timeframe. Use Window and Layout to work with several charts.","登录后从自选列表或搜索选择品种，再选择时间周期。使用“窗口”和“布局”同时查看多个图表。"],
    ["Оглавление слева ведёт к конкретным функциям. Поиск проверяет названия разделов, инструкции и частые вопросы; например, введите «B-ADJ», «объём», «пустое окно» или «перетащить».","The contents lead to specific features. Search covers headings, instructions and FAQs: try B-ADJ, volume, empty window or drag.","左侧目录可定位具体功能。搜索覆盖标题、说明和常见问题，例如 B-ADJ、成交量、空窗口或拖动。"]
  ]);
  add("terminal",["Терминал: основные действия","Terminal essentials","终端基础"],[
    ["Верхняя панель управляет выбранным графиком: инструмент, рынок, таймфрейм, индикаторы, окна, оповещения, тип графика и настройки. Слева находятся инструменты рисования, справа — списки и информационные панели.","The top toolbar controls the selected chart: instrument, market, timeframe, indicators, windows, alerts, chart type and settings. Drawing tools are on the left; watchlists and information panels are on the right.","顶部工具栏控制当前图表：品种、市场、周期、指标、窗口、提醒、图表类型和设置。左侧是绘图工具，右侧是自选列表与信息面板。"],
    ["Если открыто несколько графиков, сначала щёлкните нужное окно. Его инструмент и настройки становятся текущими для верхней панели. Поиск меняет инструмент активного окна с учётом синхронизации. Перетаскивание назначает тикер только окну, в которое его отпустили.","With multiple charts, click the target window first. Its instrument and settings control the toolbar. Search respects symbol synchronization. A dropped symbol is assigned only to the window where it is released.","有多个图表时，先点击目标窗口。顶部工具栏显示其品种与设置。搜索遵循品种同步设置。拖入品种仅作用于松开时所在的目标窗口。"]
  ]);
  add("windows",["Окна, пустое состояние и перетаскивание","Windows, empty state and drag-and-drop","窗口、空状态与拖放"],[
    ["Добавление: нажмите «Окно», затем выберите график или индикатор. В новом окне выберите инструмент через «Списки наблюдения» или «Каталог». За заголовок окно можно переместить, за край — изменить размер.","Add a window with Window, then choose a chart or indicator. In a new chart choose an instrument from Watchlists or Catalogue. Drag the title to move a window and its edges to resize it.","点击“窗口”添加图表或指标。新图表可从“自选列表”或“品种目录”选择品种。拖动标题移动窗口，拖动边缘调整大小。"],
    ["Перетащите название тикера из списка наблюдения в нужное окно графика. В пустом новом окне появится график этого инструмента. Если все окна закрыты, бросьте тикер в свободную область терминала — основной график откроется снова.","Drag the symbol name from a watchlist into the target chart. An empty new window becomes a chart for that instrument. If all windows are closed, drop a symbol on the empty terminal area to reopen the main chart.","将自选列表中的品种名称拖入目标图表。空的新窗口会变成该品种的图表。所有窗口关闭后，可将品种拖入终端空白区域重新打开主图表。"],
    ["Когда графиков нет, прежний тикер в верхней панели не показывается. Состояние «Все окна закрыты» означает закрытую раскладку, а не отсутствие рыночных данных. На ПК доступно до {charts} графиков и {windows} дополнительных окон; на узком экране лимиты меньше.","With no charts, the toolbar does not show the previous symbol. All windows closed means the workspace is closed, not that market data is missing. Desktop supports up to {charts} charts and {windows} additional windows; narrow screens have lower limits.","没有图表时，顶部不显示之前的品种。“所有窗口已关闭”表示布局已关闭，并非缺少行情数据。桌面最多支持 {charts} 个图表和 {windows} 个附加窗口；窄屏限制更低。"]
  ],"terminal");
  add("watchlists",["Списки, каталог и выбор тикера","Watchlists, catalogue and symbol selection","自选列表、目录与品种选择"],[
    ["Справа выберите нужный список. Создание списка находится внутри всплывающего окна «Списки»: нажмите «Новый список», введите имя и подтвердите. Меню «…» позволяет переименовать, очистить или удалить доступный список.","Choose a watchlist on the right. To create one, open Lists, choose New list, enter its name and confirm. The … menu lets you rename, clear or delete an available list.","在右侧选择自选列表。创建列表：打开“列表”弹窗，点击“新建列表”，输入名称并确认。“…”菜单可重命名、清空或删除可用列表。"],
    ["При выборе инструмента для графика вкладка «Списки наблюдения» показывает сохранённые списки и их инструменты, а «Каталог» — полный поиск по рынкам, странам и биржам. Выбор другого списка в поиске не переключает список в правой панели.","In symbol selection, Watchlists shows saved lists and their instruments; Catalogue provides full search by market, country and exchange. Browsing another list in search does not change the sidebar's active list.","选择图表品种时，“自选列表”显示已保存的列表及品种，“品种目录”提供按市场、国家和交易所的完整搜索。在搜索中浏览其他列表不会切换右侧当前列表。"],
    ["Списки и настройки графиков синхронизируются между сайтами в одном аккаунте. У одного инструмента могут быть разные поставщики данных и контракты: для совпадения сравнивайте источник и точный тикер.","Watchlists and chart settings synchronize across the sites under the same account. An instrument may have different providers and contracts: compare both the source and exact symbol.","同一账户下，自选列表和图表设置会在网站间同步。同一资产可能有不同数据源和合约：请同时核对数据源和准确代码。"]
  ],"terminal");
  add("markets",["Спот, фьючерсы, склейки и B-ADJ","Spot, futures, continuous contracts and B-ADJ","现货、期货、连续合约与 B-ADJ"],[
    ["Плашка рынка рядом с инструментом предлагает связанные варианты, доступные для данного актива. Спот и фьючерс — разные инструменты: их цены и объёмы могут отличаться. Датированный фьючерс имеет срок исполнения.","The market selector offers related instruments available for the asset. Spot and futures are different instruments: their prices and volumes may differ. A dated future has an expiry.","品种旁的市场选择器提供该资产可用的关联品种。现货和期货是不同品种，价格与成交量可能不同。到期期货有明确交割日期。"],
    ["Склейки с окончанием 1! или 2! объединяют последовательные фьючерсные контракты. Это не отдельный торгуемый контракт. Для конкретного месяца выберите точный контракт в каталоге или в списке контрактов.","Continuous symbols ending in 1! or 2! combine successive futures contracts; they are not separate tradable contracts. For a specific month, choose the exact contract from the catalogue or contract list.","以 1! 或 2! 结尾的连续代码连接多个期货合约，本身不是独立可交易合约。要查看具体月份，请在目录或合约列表选择准确合约。"],
    ["B-ADJ включает или выключает обратную корректировку истории поддерживаемой склейки при смене контрактов. Настройка меняет исторические уровни; сравнивайте графики одной склейки при одинаковом положении B-ADJ.","B-ADJ toggles back-adjustment of a supported continuous series across contract rolls. It changes historical levels; compare the same continuous series with matching B-ADJ settings.","B-ADJ 控制支持的连续合约在换月时是否进行历史后复权，会改变历史价位。比较图表时应使用相同连续代码和 B-ADJ 状态。"]
  ],"terminal");

  for(let g=1;g<=HELP_COUNTS.termGroups.length;g++) {
    const blocks=[];
    for(let i=1;i<=HELP_COUNTS.termGroups[g-1];i++) {
      const heading=dict[`help.term.g${g}.i${i}b`], text=dict[`help.term.g${g}.i${i}`];
      if(text) blocks.push({heading,text});
    }
    docs.push({id:`terminal-${g}`,parent:"terminal",title:dict[`help.term.g${g}t`],blocks});
  }
  add("data",["Котировки, задержка и объёмы","Quotes, delays and volume","行情、延迟与成交量"],[
    ["Смотрите источник данных и отметку задержки. Отложенные котировки не равны отсутствию торгов. Если свеча ещё загружается, дождитесь ответа источника: одна цена сама по себе не содержит открытие, максимум, минимум и объём всей свечи.","Check the provider and delay marker. Delayed quotes do not mean no trading. If a candle is loading, wait for the provider: one quote cannot describe the entire candle's open, high, low and volume.","请查看数据源和延迟标记。行情延迟不表示没有交易。K线加载时需等待数据源：单个报价无法表示整根K线的开高低及成交量。"],
    ["На рынках без реальных объёмов некоторые объёмные расчёты недоступны либо помечены как оценка. Знак ≈ означает приблизительный расчёт по свечам. Для CVD, дельты, футпринта и профиля различайте расчёт по сделкам и оценку по OHLCV.","On feeds without real volume, volume studies may be unavailable or marked as estimates. The ≈ marker means candle-based estimation. For CVD, delta, footprint and volume profile, distinguish trade-based data from OHLCV estimates.","没有真实成交量的数据源可能无法提供部分成交量指标，或仅提供估算。“≈”表示基于K线估算。使用 CVD、Delta、足迹图和成交量分布时，应区分逐笔数据与 OHLCV 估算。"]
  ],"terminal");
  add("calendar",["Календарь событий","Economic calendar","经济日历"],[
    ["Кнопка «Календарь» в верхней панели открывает окно поверх терминала. График и выбранные инструменты остаются на месте. Закройте окно крестиком, Escape или нажатием на затемнённую область.","Calendar in the top toolbar opens a modal over the terminal, preserving charts and selected symbols. Close it with the cross, Escape or the dimmed backdrop.","顶部“日历”按钮在终端上方打开弹窗，图表及所选品种保持不变。点击关闭、按 Escape 或点击遮罩即可关闭。"],
    ["Переключайте «Календарь» и «Список», период, страны и категории; строка поиска ищет события. Время показывается в выбранном часовом поясе. Нажмите день или событие для подробностей и напоминаний.","Switch Calendar/List, period, countries and categories; search finds events. Times use the selected zone. Open a day or event for details and reminders.","可切换日历/列表、日期范围、国家和分类，搜索框用于查找事件。时间按所选时区显示。点击日期或事件可查看详情并设置提醒。"]
  ]);
  add("calculator",["Калькулятор риска","Risk calculator","风险计算器"],[
    ["Откройте «Калькулятор» в верхней панели. Выберите фьючерс или включите ручной ввод параметров, укажите депозит, цену входа, стоп и допустимый риск. Калькулятор покажет допустимое количество контрактов по введённым данным.","Open Calculator in the toolbar. Choose a future or manual contract parameters, then enter deposit, entry, stop and risk. It calculates contract quantity from those inputs.","打开顶部“计算器”，选择期货或手动参数，输入资金、入场价、止损和风险比例，即可根据输入计算合约数量。"],
    ["Проверьте шаг цены, стоимость шага, валюту и актуальность параметров контракта. Расчёт не размещает заявку и не открывает сделку.","Check tick size, tick value, currency and whether contract parameters are current. The calculation does not place an order or open a trade.","请核对最小变动价位、每跳价值、币种及合约参数是否最新。计算不会提交委托或建立仓位。"]
  ]);
  add("settings",["Настройки и синхронизация","Settings and synchronization","设置与同步"],[
    ["Общие настройки приложения находятся в разделе «Настройки». Язык и тема также доступны в нижней панели ПК. Параметры самого графика открываются кнопкой «Настройки» в его верхней панели.","General app preferences are under Settings. Language and theme are also in the desktop footer. Chart-specific settings are opened with Settings in the chart toolbar.","应用常规设置位于“设置”页面。桌面底部也可切换语言和主题。图表自身的参数通过图表顶部“设置”按钮打开。"],
    ["Настройка масштаба относится к интерфейсу приложения, а размер текста списка — к шрифтам списка наблюдения. Для продолжения работы на другом сайте войдите в тот же аккаунт и выберите тот же источник и инструмент.","App scale changes interface size, while watchlist text size controls watchlist fonts. To continue on the other site, use the same account, data source and instrument.","应用缩放改变界面大小，自选列表文字大小控制列表字体。要在另一网站继续使用，请登录相同账户并选择相同数据源与品种。"]
  ]);
  add("terminal-faq",["Частые вопросы по терминалу","Terminal FAQ","终端常见问题"],[
    ["Не вижу график, но список справа есть. Проверьте, не закрыты ли все окна. Добавьте окно графика или перетащите тикер в свободную область.","The list is visible but no chart appears: check whether all windows are closed. Add a chart window or drag a symbol onto the empty area.","右侧列表可见但没有图表：请检查是否所有窗口均已关闭。添加图表窗口或将品种拖入空白区域。"],
    ["Почему цены одного актива разные? Сравните источник, рынок (спот или фьючерс), месяц контракта, номер склейки, B-ADJ и отметку задержки.","Why do prices differ for one asset? Compare provider, spot/futures market, contract month, continuous rank, B-ADJ and delay marker.","同一资产价格为何不同？请核对数据源、现货/期货市场、合约月份、连续合约序号、B-ADJ 和延迟标记。"],
    ["Изменился не тот график. Сначала выберите нужное окно и проверьте, включена ли синхронизация инструментов. При перетаскивании отпускайте тикер внутри целевого окна.","The wrong chart changed: select the intended window and check symbol synchronization. Drop a dragged symbol inside the target window.","变更了错误的图表：先选择目标窗口，并检查品种同步状态。拖动品种时应在目标窗口内松开。"],
    ["Где избранные инструменты рисования? Добавьте инструмент звёздочкой в его меню, а кнопку звезды на левой панели используйте для показа или скрытия плавающей панели. Перемещайте её за ручку.","Where are favourite drawing tools? Star a tool in its menu and use the left toolbar's star to show or hide the floating panel. Drag its handle to move it.","收藏绘图工具在哪里？在工具菜单点星标，使用左侧星形按钮显示或隐藏浮动面板，并通过把手拖动面板。"],
    ["Почему объём равен нулю или стоит ≈? Поставщик может не передавать реальные объёмы; часть исследований использует оценку по свечам. Уточните источник данных.","Why is volume zero or marked ≈? The provider may not supply real volume; some studies estimate it from candles. Check the data source.","成交量为何为零或标记 ≈？数据源可能未提供真实成交量，部分指标基于K线估算。请核对数据源。"],
    ["Как увидеть новые изменения приложения? Откройте «Настройки» → «Обновить приложение» или обновите веб-страницу. Обновление данных графика и установка новой версии интерфейса — разные действия.","How do I get UI updates? Use Settings → Update app, or reload the web page. Refreshing market data and installing a new UI version are different actions.","如何获得界面更新？使用“设置 → 更新应用”或刷新网页。刷新行情与安装新界面版本是不同操作。"]
  ],"terminal");

  const prefixes:Record<string,string>={registration:"reg",install:"inst",cabinet:"cab",board:"board",ideas:"ideas",rating:"rating","paid-ideas":"paid",channels:"ch",payments:"pay","payment-link":"plink",commission:"fee",chat:"chat",notifications:"ntf",rules:"rules",faq:"faq","whats-new":"new"};
  const terminalSections=new Set(["registration","install","notifications","rules"]);
  for(const section of HELP_SECTIONS) {
    const prefix=prefixes[section.id];if(!prefix || (terminalOnly && !terminalSections.has(section.id)))continue;
    const blocks=Object.entries(dict).filter(([key])=>key.startsWith(`help.${prefix}.`)&&!key.endsWith('.title')).map(([key,text])=>({heading: /(?:\d+t|Title|\d+b|\.q\d+)$/.test(key)?text:undefined,text: /(?:\d+t|Title|\d+b|\.q\d+)$/.test(key)?"":text}));
    if(blocks.length)docs.push({id:section.id,title:dict[section.key]||section.id,blocks});
  }
  for(const doc of docs)for(const block of doc.blocks)block.text=block.text.replaceAll("{charts}",String(MAX_CHARTS)).replaceAll("{windows}",String(MAX_WINDOWS));
  const headings:Record<string,Copy[]>={
    general:[["", "", ""],["Первый график","Your first chart","第一个图表"],["Поиск по руководству","Searching the guide","搜索指南"]],
    terminal:[["Панели и инструменты","Panels and tools","面板与工具"],["Активный график","The active chart","当前图表"]],
    windows:[["Добавьте окно","Add a window","添加窗口"],["Назначьте инструмент","Assign a symbol","指定品种"],["Пустая раскладка","An empty workspace","空布局"]],
    watchlists:[["Создание и управление списками","Create and manage lists","创建与管理列表"],["Выбор инструмента","Choose a symbol","选择品种"],["Синхронизация между сайтами","Synchronize across sites","跨网站同步"]],
    markets:[["Спот и фьючерсы","Spot and futures","现货与期货"],["Непрерывные контракты","Continuous contracts","连续合约"],["Обратная корректировка B-ADJ","B-ADJ back-adjustment","B-ADJ 后复权"]],
    data:[["Источник и задержка","Provider and delay","数据源与延迟"],["Реальные и расчётные объёмы","Real and estimated volume","真实与估算成交量"]],
    calendar:[["Календарь поверх графика","Calendar over the chart","图表上方的日历"],["Периоды и фильтры","Periods and filters","日期与筛选"]],
    calculator:[["Расчёт позиции","Calculate a position","计算仓位"],["Параметры контракта","Contract parameters","合约参数"]],
    settings:[["Где находятся настройки","Where to find settings","设置在哪里"],["Масштаб и синхронизация","Scale and synchronization","缩放与同步"]]
  };
  for(const doc of docs) {
    doc.blocks=doc.blocks.reduce<KnowledgeBlock[]>((blocks,block)=>{
      const previous=blocks.at(-1);
      if(!block.heading && block.text && previous?.heading && !previous.text) previous.text=block.text;
      else blocks.push({...block});
      return blocks;
    },[]);
    doc.blocks.forEach((block,i)=>{
      const heading=headings[doc.id]?.[i];if(heading && L(locale,heading))block.heading=L(locale,heading);
      if(doc.id==="windows")block.kind="step";
      if(doc.id==="general" && i===2)block.kind="note";
      if(doc.id==="terminal-faq") {
        const split=/\?\s+|？|[.。]\s+|：/.exec(block.text);
        if(split && split.index>0 && split.index<180) {
          const answer=block.text.slice(split.index+split[0].length).trim();
          if(answer){block.heading=block.text.slice(0,split.index+1);block.text=answer;}
        }
      }
    });
  }
  return docs;
}
