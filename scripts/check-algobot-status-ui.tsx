import React from 'react';
import assert from 'node:assert/strict';
import {renderToStaticMarkup} from 'react-dom/server';
import BotStatusRows from '../src/components/chart/AlgoBotStatusRows';
import type {BotStatus} from '../src/lib/chart/algobot-status';
import ElderSettingsInfo from '../src/components/chart/ElderSettingsInfo';

const row:BotStatus={uid:'elder',id:'test10',name:'Элдер · три экрана 4H/1H/15m',chart:'BTCUSDT · 1ч',precision:2,history:true,state:'blocked',message:'Выберите график 15м и срок удержания «Интрадей»'};
const render=(value:BotStatus)=>renderToStaticMarkup(<BotStatusRows rows={[value]} onSettings={()=>{}}/>);
let html=render(row);
assert.ok(html.includes('Выберите график 15м'));
assert.ok(html.includes('Настройки'));
assert.ok(!html.includes('Входов в истории'),'no invented zero history before a server response');
const bot={events:[],trades:[],active:null,rule:'Разворот MACD 4ч',status:'',dynamicLevel:null,
  screens:[{label:'Экран 1 · тренд 4ч',detail:'MACD: ▲ вверх / лонг',state:'ready' as const},
    {label:'Экран 2 · откат 1ч',detail:'Откат подтверждён',state:'ready' as const},
    {label:'Экран 3 · вход 15м',detail:'Ожидание свежей котировки',state:'waiting' as const}]};
html=render({...row,bot,state:'waiting',message:'Ожидание: условия входа пока не совпали'});
for(const phrase of ['Экран 1','Экран 2','Экран 3','Ожидание свежей котировки','Исторических отметок пока нет.','Разворот MACD 4ч'])assert.ok(html.includes(phrase),phrase);
html=render({...row,bot:{...bot,active:{entry:100.21,stop:99.39,side:1,t:1,at:1}},state:'active',message:'Активный сигнал: ЛОНГ ▲',history:false});
assert.ok(html.includes('100,21'));assert.ok(html.includes('99,39'));
assert.ok(html.includes('Показ истории выключен'));
assert.ok(!html.includes('ТЕЙК'));
html=renderToStaticMarkup(<ElderSettingsInfo params={{elderTrendTf:'W',elderPullbackTf:'D',elderEntryTf:'240',elderMacdFast:6,elderMacdSlow:20,elderMacdSignal:5,elderForcePeriod:7,elderStopMode:'atr',elderAtrPeriod:10,elderAtrMultiplier:2,elderStopTicks:3}}/>);
for(const phrase of ['1Н','1Д','4ч','6','20','5','7','2 ATR (10)','от цены входа'])assert.ok(html.includes(phrase),phrase);
assert.ok(!html.includes('фиксированная'));
html=renderToStaticMarkup(<ElderSettingsInfo params={{elderTrendTf:'60',elderPullbackTf:'60'}}/>);
assert.ok(html.includes('role="alert"'));assert.ok(html.includes('До исправления расчёт остановлен'));
console.log('PASS actual status UI markup: immediate TF guidance, settings, three screens, waiting/active, price precision, history state and no invented take');
