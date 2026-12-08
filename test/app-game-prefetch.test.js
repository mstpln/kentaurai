import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { enhanceAppPerformanceHtml } from '../src/app-performance-v1.js';

test('Spel navigation prefetches its real endpoint without treating tab names as game types', () => {
  const requests=[];
  const listeners=new Map();
  class NavigationElement {
    closest(selector) {
      return selector==='.nav-item[data-page]'?{dataset:{page:'games'}}:null;
    }
  }
  const state={gameTab:'upcoming',upcomingType:'all',gameSort:'latest',gameOffsets:{V75:20,V85:40,V86:60}};
  const context=vm.createContext({
    state,URLSearchParams,Element:NavigationElement,PAGE_SIZE:20,
    api:async path=>{requests.push(path);return{};},
    renderEntityList:async()=>{},openDetail:async()=>{},renderGames:async()=>{},
    setNav:()=>{},app:{innerHTML:''},esc:value=>value,
    document:{addEventListener:(name,listener)=>listeners.set(name,listener)},
    window:{requestIdleCallback:()=>{}},setTimeout:()=>0,clearTimeout:()=>{}
  });
  const html=enhanceAppPerformanceHtml('<html><head></head><body></body></html>');
  vm.runInContext(html.match(/<script id="kentaurai-performance-v1-script">([\s\S]*?)<\/script>/)[1],context);
  const hover=()=>listeners.get('pointerover')({target:new NavigationElement()});
  for (const [changes,expected] of [
    [{gameTab:'upcoming',upcomingType:'all'},'/games/upcoming'],
    [{gameTab:'upcoming',upcomingType:'V75'},'/games/upcoming?type=V75'],
    [{gameTab:'upcoming',upcomingType:'V86'},'/games/upcoming?type=V86'],
    [{gameTab:'history',historyType:'V85',historyOffset:20},'/games?type=V85&sort=latest&limit=20&offset=20'],
    [{gameTab:'history',historyType:'all',historyOffset:0},'/games?sort=latest&limit=20&offset=0'],
    [{gameTab:'v75'},'/games?type=V75&sort=latest&limit=20&offset=20'],
    [{gameTab:'statistics',statsType:'V75'},'/games/statistics?type=V75'],
    [{gameTab:'overview'},'/games/summary']
  ]) {
    Object.assign(state,changes);
    hover();
    assert.equal(requests.at(-1),expected);
  }
  const previousCount=requests.length;
  Object.assign(state,{gameTab:'unknown-navigation'});
  hover();
  Object.assign(state,{gameTab:'upcoming',upcomingType:'unknown-product'});
  hover();
  assert.equal(requests.length,previousCount);
  assert.ok(requests.every(path=>!/type=(UPCOMING|HISTORY|STATISTICS)/.test(path)));
});
