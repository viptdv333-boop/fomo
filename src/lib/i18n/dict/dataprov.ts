import type { SectionDict } from "./types";

// Data providers: the keys a user pastes to get market data on his own account. Rows are [key, ru, en, cn].
const rows: [string, string, string, string][] = [
  ["nav.dataProviders", "Доступ к рынкам", "Market access", "市场接入"],
  ["seo.dataproviders.title", "Доступ к рынкам — FOMO Terminal", "Market access — FOMO Terminal", "市场接入 — FOMO Terminal"],
  ["is.src.provider", "Данные по вашему ключу провайдера", "Data through your provider key", "通过您的提供商密钥获取数据"],
  ["is.src.providerLocked", "Нужен ключ провайдера: подключите его, чтобы открыть график", "A provider key is needed: connect it to open the chart", "需要提供商密钥：连接后即可打开图表"],
  ["pg.needs", "Для этого инструмента требуется подключение доступа к котировкам.", "This instrument requires market-data access.", "此品种需要开通行情访问。"],
  ["pg.paste", "Вставьте ключ доступа к котировкам.", "Paste your market-access key.", "粘贴行情访问密钥。"],
  ["pg.connected", "Ключ подключён. Доступ включится после обновления.", "The key is connected. Access will be enabled after refresh.", "密钥已连接，刷新后即可使用。"],
  ["pv.err.key", "Ключ не принят. Проверьте его в разделе «Доступ к рынкам».", "Key not accepted. Check it in Market access.", "密钥未被接受，请在“市场接入”中检查。"],
  ["pv.err.limit", "Лимит запросов вашего ключа исчерпан. Повторим автоматически.", "The request limit of your key is used up. We retry automatically.", "您的密钥请求额度已用完，将自动重试。"],
  ["pv.err.plan", "Этот инструмент недоступен в вашем тарифе.", "This instrument is not available on your plan.", "您的套餐不包含此品种。"],
  ["pv.err.symbol", "Инструмент не найден.", "Instrument not found.", "未找到此品种。"],
  ["pv.err.network", "Не удалось загрузить котировки. Повторим автоматически.", "Could not load quotes. Retrying automatically.", "无法加载行情，将自动重试。"],
  ["pg.back", "Открыть другой инструмент", "Open another instrument", "打开其他品种"],
  ["pg.all", "Настройки доступа к рынкам", "Market-access settings", "市场接入设置"],
  ["dp.title", "Доступ к рынкам", "Market access", "市场接入"],
  ["dp.lead", "Управляйте доступом к котировкам. Ключ хранится зашифрованным и не возвращается в браузер.", "Manage your access to quotes. Keys are stored encrypted and never returned to the browser.", "管理行情访问。密钥加密存储，不会返回浏览器。"],
  ["dp.market.moex", "МосБиржа", "Moscow Exchange", "莫斯科交易所"],
  ["dp.market.crypto", "Криптовалюты", "Crypto", "加密货币"],
  ["dp.market.world", "Мировые рынки", "World markets", "全球市场"],
  ["dp.market.world.sub", "Акции, индексы, ETF, форекс, криптовалюты", "Stocks, indices, ETFs, forex, crypto", "股票、指数、ETF、外汇、加密货币"],
  ["dp.market.us", "Американский рынок", "US market", "美国市场"],
  ["dp.market.us.sub", "Акции, ETF, фонды, опционы, фьючерсы CME и ICE", "Stocks, ETFs, funds, options, CME and ICE futures", "股票、ETF、基金、期权、CME 与 ICE 期货"],
  ["dp.g.live", "Данные в реальном времени", "Real-time data", "实时数据"],
  ["dp.g.trades", "Сделки по тикам", "Tick trades", "逐笔成交"],
  ["dp.g.depth", "Стакан", "Order book", "盘口深度"],
  ["dp.g.futoi", "Открытый интерес FUTOI, суперсвечи, алерты", "FUTOI open interest, supercandles, alerts", "FUTOI 持仓、超级K线、预警"],
  ["dp.g.oi", "Открытый интерес и ставки", "Open interest and funding", "持仓量与资金费率"],
  ["dp.g.fx", "Форекс: все основные пары и металлы", "Forex: all major pairs and metals", "外汇：主要货币对与贵金属"],
  ["dp.g.fxcme", "Валютные фьючерсы CME", "CME currency futures", "CME 外汇期货"],
  ["dp.g.moexfx", "Валюта МосБиржи (USD/RUB и др.)", "Moscow Exchange currency (USD/RUB etc.)", "莫斯科交易所外汇（USD/RUB 等）"],
  ["dp.g.seconds", "Секундные бары", "Second bars", "秒级K线"],
  ["dp.g.world", "Свечи и цены по всему миру", "Candles and prices worldwide", "全球K线与价格"],
  ["dp.g.futures", "Фьючерсы, акции и опционы США", "US futures, stocks and options", "美国期货、股票与期权"],
  ["dp.noKey", "Ключ не нужен: данные открытые", "No key needed: the data is public", "无需密钥：数据公开"],
  ["dp.connected", "Подключено", "Connected", "已连接"],
  ["dp.keyPh", "Вставьте ключ", "Paste the key", "粘贴密钥"],
  ["dp.save", "Проверить и сохранить", "Check and save", "验证并保存"],
  ["dp.replace", "Заменить ключ", "Replace the key", "更换密钥"],
  ["dp.remove", "Удалить ключ", "Remove the key", "删除密钥"],
  ["dp.removeSure", "Точно удалить?", "Really remove?", "确定删除？"],
  ["dp.getKey", "Где взять ключ", "Where to get a key", "在哪里获取密钥"],
  ["dp.saved", "Ключ принят и сохранён", "The key is accepted and saved", "密钥已接受并保存"],
  ["dp.onAccount", "Ключ", "Key", "密钥"],
  ["dp.err.unauthorized", "Войдите в аккаунт, чтобы подключать данные.", "Sign in to connect data.", "请登录后连接数据。"],
  ["dp.err.unavailable", "Подключение ключей сейчас недоступно на сервере.", "Connecting keys is not available on the server right now.", "服务器暂时无法连接密钥。"],
  ["dp.err.rate", "Слишком много попыток. Повторите через несколько минут.", "Too many attempts. Try again in a few minutes.", "尝试次数过多，请几分钟后重试。"],
  ["dp.err.key-format", "Ключ выглядит неверно: вставьте его целиком, без пробелов.", "The key looks wrong: paste all of it, with no spaces.", "密钥格式有误：请完整粘贴，不含空格。"],
  ["dp.err.key-invalid", "Ключ не принят.", "Key not accepted.", "密钥未被接受。"],
  ["dp.err.check-failed", "Не удалось проверить ключ. Повторите позже.", "Could not verify the key. Try again later.", "无法验证密钥，请稍后重试。"],
  ["dp.err.generic", "Не получилось. Повторите позже.", "That did not work. Try again later.", "操作失败，请稍后重试。"],
];

const dict: SectionDict = { ru: {}, en: {}, cn: {} };
for (const [key, ru, en, cn] of rows) {
  dict.ru[key] = ru;
  dict.en[key] = en;
  dict.cn[key] = cn;
}

export default dict;
