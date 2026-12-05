/** Existing IDs are stable so saved charts keep their strategy and settings. */
export const STRATEGY_BOTS = [
  {id:'test2',family:'noise_area',name:'Noise Area + VWAP'},
  {id:'test3',family:'connors_rsi2',name:'RSI(2) · откат по тренду'},
  {id:'test4',family:'bb20_reentry',name:'Bollinger · возврат в диапазон'},
  {id:'test5',family:'double_seven',name:'Double Seven'},
  {id:'test6',family:'ibs_one_bar',name:'IBS · крайнее закрытие'},
  {id:'test7',family:'opening_range_breakout',name:'ORB · пробой открытия'},
  {id:'test8',family:'intraday_momentum',name:'Внутридневной импульс'},
  {id:'test9',family:'time_series_momentum',name:'Time-series momentum'},
  {id:'test10',family:'elder_three_screens',name:'Элдер · три экрана 4H/1H/15m'},
] as const;
export const TEST_BOTS = STRATEGY_BOTS.map(bot=>bot.id);
export const strategyBotName = (id:string) => STRATEGY_BOTS.find(bot=>bot.id===id)?.name || id;
export const isTestBot = (id: string) => (TEST_BOTS as readonly string[]).includes(id);
export const canUseTestBots = (role: unknown) => role === 'ADMIN' || role === 'OWNER';

export const isRestrictedBot = (id: string) => isTestBot(id) || id === 'math_route';
