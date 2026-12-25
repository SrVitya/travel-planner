'use strict';
(function(){
const $=s=>document.querySelector(s), tabs=$('#tabs'), dash=$('#dashboard'), flightPanel=$('#flightpanel');
const people=['Дима','Оля','Аня','Витя'], currencies=['RUB','THB','VND','USD','EUR','CHF','CNY','KZT','UZS'];
const cities=[
['Москва','Europe/Moscow',55.76,37.62],['Санкт-Петербург','Europe/Moscow',59.93,30.34],['Шымкент','Asia/Almaty',42.32,69.59],['Бангкок','Asia/Bangkok',13.76,100.50],['Дананг','Asia/Ho_Chi_Minh',16.05,108.20],['Хошимин','Asia/Ho_Chi_Minh',10.82,106.63],['Гуанчжоу','Asia/Shanghai',23.13,113.26],['Ташкент','Asia/Tashkent',41.31,69.24],['Пекин','Asia/Shanghai',39.90,116.41]];
const keys=['hotels','places','expenses','plans'];
let memory={}, installPrompt=null, current='home', editing={}, rates=null, requestVersion=0, storageFailed=false;
function read(k,fallback){try{const raw=localStorage.getItem('trip-v4-'+k);return raw===null?(memory[k]??fallback):JSON.parse(raw)}catch(e){return memory[k]??fallback}}
function save(k,v){memory[k]=v;try{localStorage.setItem('trip-v4-'+k,JSON.stringify(v));return true}catch(e){storageFailed=true;notice('Хранилище недоступно: данные только до закрытия страницы');return false}}
function items(k){const a=read(k,[]);return Array.isArray(a)?a:[]}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
const id=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2);
const fmt=(n,c)=>new Intl.NumberFormat('ru-RU',{style:'currency',currency:c,maximumFractionDigits:['VND','UZS'].includes(c)?0:2}).format(n);
function options(a,v){return a.map(x=>'<option'+(x===v?' selected':'')+'>'+esc(x)+'</option>').join('')}
function field(label,name,type='text',value='',extra=''){return '<label class="field">'+esc(label)+'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+extra+'></label>'}
function select(label,name,arr,val){return '<label class="field">'+esc(label)+'<select name="'+name+'">'+options(arr,val)+'</select></label>'}
function textArea(label,name,value=''){return '<label class="field">'+esc(label)+'<textarea name="'+name+'">'+esc(value)+'</textarea></label>'}
function maps(q){return 'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(q)}
function link(label,url){return '<a class="action" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+esc(label)+' ↗</a>'}
function btn(label,action,key=''){return '<button type="button" data-action="'+action+'" data-key="'+esc(key)+'">'+esc(label)+'</button>'}
function panel(title,body){return '<section class="panel"><h2>'+esc(title)+'</h2>'+body+'</section>'}
function today(zone='Asia/Bangkok'){return new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())}
function shortDate(s){if(!/^\d{4}-\d{2}-\d{2}$/.test(s||''))return '—';return s.slice(8,10)+'.'+s.slice(5,7)}
function dateOf(s){return /^\d{2}\.\d{2}$/.test(s)?(s.endsWith('.12')?'2026':'2027')+'-'+s.slice(3)+'-'+s.slice(0,2):''}
function safeDate(s){return typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))}
function note(){return '<p class="sub">Данные этого раздела хранятся на устройстве. Для передачи другим участникам используйте экспорт и импорт во вкладке «Ещё». Автоматической синхронизации нет.</p>'}
function setView(v){if(current==='places'&&v!=='places'){placeLive.clear();placeRoute.clear();placeDraft=null;placeResults=[];placeLookupSerial++}current=v;requestVersion++;for(const b of tabs.children)b.setAttribute('aria-pressed',String(b.dataset.view===v));flightPanel.hidden=v!=='flights';dash.hidden=v==='flights';if(v==='flights'){render();return}({home:showHome,clocks:showClocks,calendar:showCalendar,weather:showWeather,hotels:showHotels,currency:showCurrency,expenses:showExpenses,places:showPlaces,more:showMore}[v]||showMore)()}
const nav=[['home','Главная'],['flights','✈ Рейсы'],['calendar','Календарь'],['clocks','Время'],['weather','Погода'],['hotels','Отели'],['currency','Валюты'],['expenses','Расходы'],['places','Места'],['more','Ещё']];
for(const [v,t] of nav){const b=document.createElement('button');b.textContent=t;b.dataset.view=v;b.onclick=()=>setView(v);tabs.append(b)}

let homeMonth='',homeDate='',homeDay='',homeWeatherRun=0,homeWeatherLoading=false,homeWeatherFailed=false,homeWeatherData={},calendarDate='';
const dayMS=86400000;
const isoDay=x=>new Date(x).toISOString().slice(0,10);
const dayStamp=d=>Date.parse(d+'T00:00:00Z');
function homeCityFor(d){
  if(d<'2026-12-19')return 'Санкт-Петербург';
  if(d==='2026-12-19')return 'Шымкент';
  if(d<'2026-12-24')return 'Бангкок';
  if(d<'2027-01-06')return 'Дананг';
  if(d<'2027-01-09')return 'Хошимин';
  return 'Санкт-Петербург';
}
function monthDays(month){
  const [y,m]=month.split('-').map(Number),first=Date.UTC(y,m-1,1),end=Date.UTC(y,m,1),start=(new Date(first).getUTCDay()+6)%7;
  const out=Array(start).fill('');
  for(let x=first;x<end;x+=dayMS)out.push(isoDay(x));
  while(out.length%7)out.push('');
  return out;
}
function homeEvents(){
  const by={};
  const add=(d,o)=>{if(safeDate(d))(by[d]||(by[d]=[])).push(o)};
  for(const f of flights){
    const r=f.r,dep=dateOf(r[3]),arr=dateOf(r[5]),who=f.g.who.join(', ');
    if(dep&&dep===arr){add(dep,{kind:'flight',icon:'✈',short:r[1],time:r[4],title:r[0]+' · '+r[1],note:r[4]+' → '+r[6]+' · '+who})}
    else{
      add(dep,{kind:'flight',icon:'↗',short:r[1],time:r[4],title:'Вылет · '+r[0]+' · '+r[1],note:r[4]+' · '+who});
      add(arr,{kind:'flight',icon:'↘',short:r[1],time:r[6],title:'Прилёт · '+r[0].split(' → ')[1]+' · '+r[1],note:r[6]+' · '+who});
    }
  }
  for(const x of items('hotels')){
    add(x.in,{kind:'hotel',icon:'⌂',short:'Заезд',title:'Заселение · '+x.title,note:[x.city,x.guests].filter(Boolean).join(' · ')});
    add(x.out,{kind:'hotel',icon:'⌂',short:'Выезд',title:'Выезд · '+x.title,note:[x.city,x.guests].filter(Boolean).join(' · ')});
  }
  for(const x of items('plans'))add(x.date,{kind:'plan',icon:'●',short:x.title,title:x.title,note:x.note||''});
  for(const a of Object.values(by))a.sort((x,y)=>(x.time||'99:99').localeCompare(y.time||'99:99'));
  return by;
}
function homeWeatherIcon(n){
  if(n===0)return '☀️';if(n<=2)return '🌤️';if(n===3)return '☁️';if(n<=48)return '🌫️';if(n<=67)return '🌧️';if(n<=77)return '❄️';if(n<=82)return '🌧️';if(n<=86)return '❄️';return '⛈️';
}
function homeForecast(d){
  const t=today(),offset=(dayStamp(d)-dayStamp(t))/dayMS;
  if(offset<0||offset>=7)return null;
  const city=homeCityFor(d),record=homeWeatherData[city],daily=record?.data?.daily,i=daily?.time?.indexOf(d)??-1;
  if(i<0||!Number.isFinite(daily.temperature_2m_max?.[i])||!Number.isFinite(daily.temperature_2m_min?.[i])||!Number.isFinite(daily.weather_code?.[i]))return null;
  return {city,max:Math.round(daily.temperature_2m_max[i]),min:Math.round(daily.temperature_2m_min[i]),code:daily.weather_code[i],rain:daily.precipitation_probability_max?.[i],cached:record.cached};
}
function paintHomeCalendar(){
  const grid=$('#home-grid'),head=$('#home-month'),detail=$('#home-day-detail'),status=$('#home-weather-status');
  if(!grid||!head||!detail||!status)return;
  const t=today(),by=homeEvents(),days=monthDays(homeMonth);
  head.textContent=new Intl.DateTimeFormat('ru-RU',{year:'numeric',month:'long',timeZone:'UTC'}).format(new Date(dayStamp(homeMonth+'-01'))).replace(' г.','');
  grid.innerHTML=['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(s=>'<div class="home-weekday">'+s+'</div>').join('')+days.map(d=>{
    if(!d)return '<div class="home-blank" aria-hidden="true"></div>';
    const events=by[d]||[],fly=events.filter(x=>x.kind==='flight'),plan=events.filter(x=>x.kind!=='flight'),wx=homeForecast(d);
    const mark=(list,cls,icon)=>list.length?'<span class="home-event '+cls+(list.length===1?' home-one':'')+'"><span aria-hidden="true">'+icon+'</span> <span class="home-event-count">'+list.length+'</span><span class="home-event-title">'+esc(list[0].short)+(list.length>1?' +'+(list.length-1):'')+'</span></span>':'';
    const label=d+(wx?', '+wx.city+', '+weatherText(wx.code)+', '+wx.min+'…'+wx.max+' °C':'')+(fly.length?', рейсов: '+fly.length:'')+(plan.length?', событий: '+plan.length:'');
    return '<button type="button" class="home-day'+(d===t?' is-today':'')+(d<t?' is-past':'')+'" data-action="home-day" data-key="'+d+'" aria-pressed="'+String(d===homeDate)+'" aria-label="'+esc(label)+'"><span class="home-day-num">'+Number(d.slice(8))+'</span>'+(wx?'<span class="home-day-weather" title="'+esc(wx.city+' · '+weatherText(wx.code))+'"><span>'+homeWeatherIcon(wx.code)+'</span><span>'+wx.max+'°</span></span>':'<span class="home-day-weather home-day-empty" aria-hidden="true"></span>')+'<span class="home-day-events">'+mark(fly,'home-flight','✈')+mark(plan,'home-plan','●')+'</span></button>';
  }).join('');
  const events=by[homeDate]||[],wx=homeForecast(homeDate);
  const dateTitle=new Intl.DateTimeFormat('ru-RU',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(dayStamp(homeDate)));
  detail.innerHTML='<div class="home-detail-head"><div><strong>'+esc(dateTitle)+'</strong>'+(homeDate===t?' <span class="home-today-label">Сегодня</span>':'')+(homeDate>='2026-12-17'&&homeDate<='2027-01-11'?'<p class="muted">'+esc(itinerary(homeDate))+'</p>':'')+'</div>'+btn('+ Событие','home-add',homeDate)+'</div>'+(wx?'<div class="home-detail-weather"><span>'+homeWeatherIcon(wx.code)+'</span><div><strong>'+esc(wx.city)+' · '+wx.max+'° / '+wx.min+'°</strong><p class="muted">'+esc(weatherText(wx.code))+(Number.isFinite(wx.rain)?' · осадки '+wx.rain+'%':'')+(wx.cached?' · сохранённый прогноз':'')+'</p></div></div>':'')+(events.length?events.map(x=>'<div class="home-detail-event"><span class="home-event-icon '+(x.kind==='flight'?'home-flight':'home-plan')+'">'+x.icon+'</span><div><strong>'+esc(x.title)+'</strong><p class="muted">'+esc(x.note)+'</p></div></div>').join(''):'<p class="muted home-empty-note">Нет запланированных событий.</p>');
  const weatherCities=[...new Set(Array.from({length:7},(_,i)=>homeCityFor(isoDay(dayStamp(t)+i*dayMS))))];
  const cached=weatherCities.some(c=>homeWeatherData[c]?.cached);
  status.textContent=homeWeatherLoading?'Погода на 7 дней: загрузка…':homeWeatherFailed?(cached?'Не удалось обновить часть прогноза · показаны сохранённые данные':'Прогноз доступен не для всех дней'):'Погода на 7 дней по маршруту Ани и Вити · Open-Meteo'+(cached?' · сохранённые данные':'');
}
async function loadHomeWeather(force=false){
  const version=++homeWeatherRun,t=today(),names=[...new Set(Array.from({length:7},(_,i)=>homeCityFor(isoDay(dayStamp(t)+i*dayMS))))];
  const required=names.map(name=>({name,city:cities.find(c=>c[0]===name),cached:read('weather-'+name,null)}));
  homeWeatherData={};homeWeatherFailed=false;homeWeatherLoading=true;
  for(const {name,cached} of required)if(cached?.data?.daily)homeWeatherData[name]={data:cached.data,cached:true};
  if(current==='home')paintHomeCalendar();
  await Promise.all(required.map(async({name,city,cached})=>{
    const age=Date.now()-Number(cached?.saved),covers=Array.from({length:7},(_,i)=>isoDay(dayStamp(t)+i*dayMS)).filter(d=>homeCityFor(d)===name).every(d=>cached?.data?.daily?.time?.includes(d));
    if(!force&&cached?.data?.daily&&age>=0&&age<1800000&&covers){if(version===homeWeatherRun)homeWeatherData[name]={data:cached.data,cached:false};return}
    try{
      const params=new URLSearchParams({latitude:city[2],longitude:city[3],current:'temperature_2m,weather_code,wind_speed_10m',daily:'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',timezone:city[1],forecast_days:'7'});
      const data=await fetchJSON('https://api.open-meteo.com/v1/forecast?'+params);
      if(!data?.current||!Array.isArray(data?.daily?.time))throw Error('Invalid forecast');
      if(version!==homeWeatherRun)return;
      save('weather-'+name,{saved:Date.now(),data});
      homeWeatherData[name]={data,cached:false};
    }catch(e){if(version===homeWeatherRun)homeWeatherFailed=true}
  }));
  if(version===homeWeatherRun){homeWeatherLoading=false;if(current==='home')paintHomeCalendar()}
}
let homeFXLocal='',homeFXSide='local',homeFXAmount='';
function homeFXDefault(c){return c==='VND'?'100000':'1000'}
function setupHomeFX(){
  const local=tripCurrency();
  if(homeFXLocal!==local){homeFXLocal=local;homeFXSide='local';homeFXAmount=homeFXDefault(local)}
}
function homeFXValue(amount,from,to){
  const v=fxNumber(amount);
  return Number.isFinite(v)&&v>=0&&v<=1e15?convertFX(v,from,to,rates?.rates):NaN;
}
function formatHomeFX(v,c){
  return Number.isFinite(v)?new Intl.NumberFormat('ru-RU',{maximumFractionDigits:c==='VND'?0:2}).format(v):'';
}
function homeFXPanel(){
  setupHomeFX();
  const c=homeFXLocal,meta=fxMeta[c];
  return '<section class="panel home-currency home-quick"><div class="home-quick-head"><h2>Быстрый обмен</h2><button type="button" data-action="home-converter" class="home-converter-link">Все валюты →</button></div><div class="home-quick-fields"><label class="home-quick-field"><span>'+meta[0]+' '+c+'</span><input id="home-local-amount" type="text" inputmode="decimal" autocomplete="off" aria-label="Сумма в местной валюте '+c+'" placeholder="0" value="'+esc(homeFXSide==='local'?homeFXAmount:formatHomeFX(homeFXValue(homeFXAmount,'RUB',c),c))+'"></label><span class="home-quick-arrow" aria-hidden="true">⇄</span><label class="home-quick-field"><span>🇷🇺 RUB</span><input id="home-rub-amount" type="text" inputmode="decimal" autocomplete="off" aria-label="Сумма в рублях" placeholder="—" value="'+esc(homeFXSide==='rub'?homeFXAmount:formatHomeFX(homeFXValue(homeFXAmount,c,'RUB'),'RUB'))+'"></label></div><div id="home-fx-rates" class="home-quick-rates"></div><div class="home-quick-status"><span id="home-fx-status" class="muted" aria-live="polite"></span><button type="button" data-action="fx-refresh" class="home-text-button">Обновить</button></div></section>';
}
function paintHomeFX(){
  const box=$('#home-fx-rates'),status=$('#home-fx-status'),localInput=$('#home-local-amount'),rubInput=$('#home-rub-amount');
  if(!box||!status||!localInput||!rubInput)return;
  const local=homeFXLocal;
  if(homeFXSide==='local')rubInput.value=formatHomeFX(homeFXValue(homeFXAmount,local,'RUB'),'RUB');
  else localInput.value=formatHomeFX(homeFXValue(homeFXAmount,'RUB',local),local);
  const targets=[...new Set([local,'USD','EUR'])];
  box.innerHTML=targets.map(c=>{
    const n=c==='VND'?1000:1,value=convertFX(n,c,'RUB',rates?.rates);
    return '<span class="home-quick-rate">'+n.toLocaleString('ru-RU')+' '+c+' <strong>'+(Number.isFinite(value)?fmt(value,'RUB'):'—')+'</strong></span>';
  }).join('');
  const n=fxNumber(homeFXAmount),invalid=homeFXAmount.trim()!==''&&(!Number.isFinite(n)||n<0||n>1e15);
  (homeFXSide==='local'?localInput:rubInput).setAttribute('aria-invalid',String(invalid));
  (homeFXSide==='local'?rubInput:localInput).setAttribute('aria-invalid','false');
  const ts=Number(rates?.time_last_update_unix);
  status.textContent=invalid?'Введите корректную сумму':Number.isFinite(ts)&&ts>0?'Курс на '+new Date(ts*1000).toLocaleDateString('ru-RU')+(rates.cached?' · сохранённый':'')+(fxError?' · '+fxError:''):(fxError||'Загружаем актуальные курсы…');
}
function bindHomeFX(){
  for(const [side,selector] of [['local','#home-local-amount'],['rub','#home-rub-amount']]){
    const input=$(selector);
    input.addEventListener('input',()=>{homeFXSide=side;homeFXAmount=input.value;paintHomeFX()});
  }
}
function showHome(){
  const t=today();if(!homeMonth||homeDay!==t){homeMonth=t.slice(0,7);homeDate=t}homeDay=t;
  dash.innerHTML=homeFXPanel()+'<section class="panel home-calendar"><div class="home-calendar-heading"><div><h2>Календарь поездки</h2><div class="home-month-nav"><button type="button" data-action="home-prev" aria-label="Предыдущий месяц">‹</button><strong id="home-month"></strong><button type="button" data-action="home-next" aria-label="Следующий месяц">›</button></div></div>'+btn('Сегодня','home-today')+'</div><div id="home-grid" class="home-grid"></div><div class="home-calendar-footer"><span><span class="home-legend-flight">✈</span> Перелёты</span><span><span class="home-legend-plan">●</span> События и отели</span></div><div class="home-weather-info"><span id="home-weather-status" class="muted"></span><button type="button" data-action="home-weather-refresh" class="home-text-button">Обновить</button></div><div id="home-day-detail" class="home-day-detail" aria-live="polite"></div></section>';
  bindHomeFX();paintHomeCalendar();paintHomeFX();loadHomeWeather(false);loadFX(false);
}
function changeHomeMonth(delta){
  const [y,m]=homeMonth.split('-').map(Number);
  homeMonth=isoDay(Date.UTC(y,m-1+delta,1)).slice(0,7);
  const t=today();homeDate=homeMonth===t.slice(0,7)?t:homeMonth+'-01';
  paintHomeCalendar();
}
function refreshHomeDay(){
  if(current==='home'&&today()!==homeDay)showHome();
}
setInterval(refreshHomeDay,30000);

function showClocks(){dash.innerHTML='<h2>Местное время</h2><div class="clock-grid">'+cities.map((c,i)=>'<div class="panel"><div class="muted">'+esc(c[0])+'</div><div class="clock-val" data-clock="'+i+'"></div><div class="sub" data-date="'+i+'"></div></div>').join('')+'</div>';tick()}
function tick(){if(current!=='clocks')return;const now=new Date();for(const c of dash.querySelectorAll('[data-clock]')){const city=cities[Number(c.dataset.clock)];c.textContent=new Intl.DateTimeFormat('ru-RU',{timeZone:city[1],hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(now)}for(const c of dash.querySelectorAll('[data-date]')){const city=cities[Number(c.dataset.date)];c.textContent=new Intl.DateTimeFormat('ru-RU',{timeZone:city[1],weekday:'short',day:'numeric',month:'short'}).format(now)}}
setInterval(tick,1000);
function itinerary(d){if(d==='2026-12-17')return 'Москва → Шымкент → Бангкок · Дима и Оля';if(d<'2026-12-20')return 'Бангкок · Дима и Оля';if(d<'2026-12-23')return 'Бангкок · все четверо';if(d==='2026-12-23')return 'Дима и Оля: Бангкок → Дананг · Аня и Витя: Бангкок';if(d==='2026-12-24')return 'Аня и Витя: Бангкок → Дананг · Дима и Оля: Дананг';if(d<'2027-01-02')return 'Вьетнам · все четверо (предварительно)';if(d<'2027-01-08')return 'Вьетнам · Оля, Аня, Витя (предварительно)';if(d<'2027-01-11')return 'Вьетнам · Оля (предварительно)';return 'Возвращение Оли'}
function showCalendar(){const dates=[],t=today();for(let x=Date.parse('2026-12-17T00:00:00Z');x<=Date.parse('2027-01-11T00:00:00Z');x+=86400000)dates.push(new Date(x).toISOString().slice(0,10));for(const d of [...items('plans').map(x=>x.date),calendarDate])if(safeDate(d)&&!dates.includes(d))dates.push(d);dates.sort((a,b)=>(a<t?1:0)-(b<t?1:0)||a.localeCompare(b));
const plans=items('plans'),hotels=items('hotels'),e=plans.find(x=>x.id===editing.plans)||{};
let body='<h2>Календарь поездки</h2><p class="sub">Дни с сегодняшнего — сверху. План совместного отдыха ориентировочный; перелёты в Дананг: Дима и Оля — 23.12, Аня и Витя — 24.12.</p>';
body+=panel(e.id?'Изменить событие':'Добавить событие','<form data-form="plans">'+field('Дата','date','date',e.date||calendarDate||t,'required')+field('Событие','title','text',e.title||'','required maxlength="160"')+textArea('Заметка','note',e.note)+'<button class="primary">Сохранить</button></form>');
for(const d of dates){let events=[];for(const f of flights){const r=f.r;if(dateOf(r[3])===d)events.push('🛫 '+r[4]+' · '+r[0]+' · '+f.g.who.join(', ')+(r[1]?' · '+r[1]:''));if(dateOf(r[5])===d)events.push('🛬 '+r[6]+' · '+r[0].split(' → ')[1]+' · '+f.g.who.join(', '))}
for(const x of hotels){if(x.in===d)events.push('Заселение · '+x.title+(x.guests?' · '+x.guests:''));if(x.out===d)events.push('Выезд · '+x.title+(x.guests?' · '+x.guests:''))}
const mine=plans.filter(x=>x.date===d);
body+='<section class="panel '+(d===t?'today':d<t?'day-past':'')+'"><strong>'+shortDate(d)+(d===t?' · Сегодня':'')+'</strong><p class="muted">'+esc(d>='2026-12-17'&&d<='2027-01-11'?itinerary(d):'')+'</p>'+events.map(s=>'<p class="entry">'+esc(s)+'</p>').join('')+mine.map(x=>'<div class="entry"><strong>'+esc(x.title)+'</strong><p class="muted">'+esc(x.note)+'</p><div class="actions">'+btn('Изменить','edit:plans',x.id)+btn('Удалить','delete:plans',x.id)+'</div></div>').join('')+'</section>'}
dash.innerHTML=body}
function entries(k,rows,renderRow){return rows.length?rows.map(x=>'<div class="entry">'+renderRow(x)+'<div class="actions">'+btn('Изменить','edit:'+k,x.id)+btn('Удалить','delete:'+k,x.id)+'</div></div>').join(''):'<p class="muted">Пока ничего не добавлено.</p>'}
const defaultHotels=[{"id":"trip-hotel-shymkent","title":"Pana Boutique Hotel Shymkent","city":"Шымкент","address":"Шымкент, улица Байсеитова, 4, Казахстан","in":"2026-12-18","out":"2026-12-19","status":"Оплачено","note":"Заезд по бронированию 18 декабря; прилёт по текущему расписанию 19 декабря в 02:30. Проверьте позднее заселение.","mapUrl":"","updated":0},{"id":"trip-hotel-ibis","title":"Ibis Styles Bangkok Silom","city":"Бангкок","address":"289 Silom Road, Silom, Bangrak District, Bangkok, Thailand","in":"2026-12-20","out":"2026-12-23","status":"Оплачено","note":"","mapUrl":"","updated":0,"guests":"Витя и Аня"},{"id":"trip-hotel-danang","title":"Апартаменты в Нгуханьшоне","city":"Дананг","address":"Ngũ Hành Sơn, Đà Nẵng, Vietnam","in":"2026-12-23","out":"2027-01-06","status":"Не указан","note":"Точная точка жилья — по ссылке Google Maps.","mapUrl":"https://maps.app.goo.gl/DeUm9hxWsgJHNyjc8?g_st=ic","updated":0},{"id":"trip-hotel-saigon","title":"Saigon Amigo Hotel","city":"Хошимин","address":"185/24 Pham Ngu Lao Street, District 1, Ho Chi Minh City, Vietnam","in":"2027-01-06","out":"2027-01-10","status":"Не указан","note":"","mapUrl":"","updated":0},{"id":"trip-hotel-bangkok-second","title":"RakYim Siam Hotel - Sukhumvit 15 โรงแรมรักษ์ยิ้มสยาม","city":"Бангкок","address":"","in":"2026-12-18","out":"2026-12-23","status":"Не указан","note":"Предварительные даты по расписанию перелётов: прилёт 18.12 в 05:50, вылет 23.12 в 16:20 (TG594). Даты бронирования не подтверждены.","mapUrl":"https://goo.gl/maps/BC1JMHdp7pkEHyvR8","updated":0,"guests":"Дима и Оля"}];
function seedHotels(){const all=items('hotels').slice();let changed=false;const seeded=read('hotel-seed-v45',false);if(!seeded){for(const h of defaultHotels){if(!all.some(x=>x.id===h.id||(String(x.title).trim().toLowerCase()===h.title.toLowerCase()&&x.in===h.in&&x.out===h.out))){all.push({...h});changed=true}}}
if(!read('hotel-seed-v46',false)){for(const h of all){if(h.id==='trip-hotel-ibis'||String(h.title).trim().toLowerCase()==='ibis styles bangkok silom'){if(!h.guests){h.guests='Витя и Аня';changed=true}}
if(h.id==='trip-hotel-bangkok-second'||h.mapUrl==='https://goo.gl/maps/BC1JMHdp7pkEHyvR8'){const n=defaultHotels.find(x=>x.id==='trip-hotel-bangkok-second');if(!h.guests){h.guests=n.guests;changed=true}if(!h.title||h.title==='Жильё Димы и Оли'){h.title=n.title;changed=true}if(!h.in){h.in=n.in;changed=true}if(!h.out){h.out=n.out;changed=true}if(!h.note||h.note==='Даты и название требуют уточнения.'){h.note=n.note;changed=true}}}}
if(!changed||save('hotels',all)){save('hotel-seed-v45',true);save('hotel-seed-v46',true)}}
function hotelMap(x){const url=String(x.mapUrl||'').trim();if(/^https:\/\/(?:maps\.app\.goo\.gl\/|goo\.gl\/maps\/|www\.google\.com\/maps\/|maps\.google\.com\/)[^\s]+$/i.test(url))return url;return maps([x.title,x.address,x.city].filter(Boolean).join(', '))}
function hotelNights(x){return safeDate(x.in)&&safeDate(x.out)?Math.round((Date.parse(x.out)-Date.parse(x.in))/86400000):null}
function hotelSort(a,b){return (a.in||'9999').localeCompare(b.in||'9999')}
function showHotels(){const all=items('hotels'),e=all.find(x=>x.id===editing.hotels)||{},t=today();const sorted=all.slice().sort((a,b)=>(a.out&&a.out<t?1:0)-(b.out&&b.out<t?1:0)||hotelSort(a,b));dash.innerHTML='<h2>Проживание</h2><p class="sub">Данные из бронирований добавлены в общий план. Изменения и новые записи хранятся на устройстве.</p>'+panel('Жильё в поездке',entries('hotels',sorted,x=>{const n=hotelNights(x),past=x.out&&x.out<t,active=x.in&&x.out&&x.in<=t&&t<x.out;return '<div style="'+(past?'opacity:.65':'')+'"><div class="top"><div><strong>'+esc(x.title)+'</strong><p class="muted">'+esc(x.city)+(x.guests?' · '+esc(x.guests):'')+'</p></div><div style="text-align:right;font-size:12px;color:'+(x.status==='Оплачено'?'#16805a':'var(--muted)')+'">'+esc(x.status||'Не указан')+(active?'<br>Период проживания':'')+'</div></div><div class="times"><div><div class="muted">Заезд</div><div class="time">'+shortDate(x.in)+'</div></div><div class="muted">'+(n===null?'Даты уточнить':n+' ноч.')+'</div><div class="right"><div class="muted">Выезд</div><div class="time">'+shortDate(x.out)+'</div></div></div><p class="muted" style="margin-top:12px">'+esc(x.address||'Точная точка на карте')+'</p><p class="sub">'+esc(x.note)+'</p><div class="actions">'+link('На карте',hotelMap(x))+(x.address?btn('Копировать адрес','copyhotel',x.id):'')+(x.mapUrl?btn('Копировать ссылку','copymaphotel',x.id):'')+'</div></div>'}))+panel(e.id?'Изменить жильё':'Добавить жильё','<form data-form="hotels">'+field('Название','title','text',e.title||'','required maxlength="150"')+field('Город','city','text',e.city||'','required maxlength="100"')+field('Кто проживает','guests','text',e.guests||'','maxlength="100"')+field('Адрес','address','text',e.address||'','maxlength="300"')+field('Ссылка Google Maps','mapUrl','url',e.mapUrl||'','maxlength="1000"')+'<div class="cols">'+field('Заезд','in','date',e.in||'')+field('Выезд','out','date',e.out||'')+'</div>'+select('Оплата','status',['Не указан','Оплачено','Не оплачено'],e.status||'Не указан')+textArea('Заметка (без номера брони)', 'note',e.note)+'<button class="primary">Сохранить</button></form>')}
const googlePlaceCats=['Кафе','Ресторан','Пляж','Велосипеды','Достопримечательность','Магазин','Другое'];
const googleLinks=new Set(['maps.app.goo.gl','goo.gl','www.google.com','google.com','maps.google.com','www.google.co.th','maps.google.co.th','www.google.com.vn','maps.google.com.vn']);
function checkedGoogleLink(value){
  try{const u=new URL(String(value||'').trim());if(u.protocol!=='https:'||u.username||u.password||u.port||!googleLinks.has(u.hostname))return '';
    if(u.hostname==='goo.gl'&&!u.pathname.startsWith('/maps/'))return '';
    if(!['maps.app.goo.gl','goo.gl'].includes(u.hostname)&&!u.hostname.startsWith('maps.google.')&&!u.pathname.startsWith('/maps'))return '';
    return u.href;
  }catch{return ''}
}
function checkedPlaceID(value){return typeof value==='string'&&/^[A-Za-z0-9_-]{5,300}$/.test(value)}
let mapsEndpoint=String(read('maps-endpoint','')||''),mapsToken='';
try{mapsToken=sessionStorage.getItem('trip-maps-access')||''}catch{}
function mapsConfigured(){return !!mapsEndpoint&&!!mapsToken}
function safeEndpoint(value){
  try{const u=new URL(String(value||'').trim());return u.protocol==='https:'&&!u.username&&!u.password&&!u.hash&&!u.search?u.href:''}catch{return ''}
}
async function mapsCall(body){
  if(!mapsConfigured())throw Error('Подключите тестовый модуль Google Maps.');
  const endpoint=safeEndpoint(mapsEndpoint);if(!endpoint)throw Error('Укажите корректный HTTPS-адрес модуля.');
  const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+mapsToken},body:JSON.stringify(body),cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(26000)});
  const d=await r.json();if(!r.ok||d.error)throw Error(d.error||'Сервис недоступен.');return d
}
function mapsSetup(){
  return '<details class="panel"><summary id="place-config-summary" style="font-weight:700;cursor:pointer">Google Maps · '+(mapsConfigured()?'тестовый модуль подключён':'настройка Demo Key')+'</summary><p class="sub">Ключ хранится только на сервере. Укажите адрес тестового модуля и его отдельный код доступа; сами ключи Google сюда не вводите.</p><form id="place-maps-config">'+field('HTTPS-адрес модуля','endpoint','url',mapsEndpoint,'maxlength="500" required')+'<label class="field">Код доступа<input name="token" type="password" autocomplete="off" maxlength="250" placeholder="'+(mapsToken?'••••••••':'Код тестового сервера')+'"></label><div class="actions"><button class="primary">Подключить</button>'+btn('Отключить','maps-disconnect')+'</div></form><p id="place-config-status" class="sub" aria-live="polite"></p><p class="sub">Поиск отправляет ссылку в Google Maps; расчёт маршрута также использует адрес выбранного отеля. Сохранённые вручную записи работают без модуля. Google Maps: <a href="https://policies.google.com/privacy" target="_blank" rel="noopener">конфиденциальность</a> · <a href="https://maps.google.com/help/terms_maps/" target="_blank" rel="noopener">условия</a>.</p></details>'
}
let placeDraft=null,placeResults=[],placeLookupSerial=0,placeHotelId='',placeMode='WALK',placeLive=new Map(),placeRoute=new Map(),placeBusy=new Set();
function eligibleHotels(){return items('hotels').slice().sort((a,b)=>String(a.in||'').localeCompare(String(b.in||'')))}
function chosenPlaceHotel(){
  const all=eligibleHotels();const manual=all.find(h=>h.id===placeHotelId);if(manual)return manual;
  const d=today(),active=all.filter(h=>h.in&&h.out&&h.in<=d&&d<h.out),inCity=active.filter(h=>h.city===homeCityFor(d));
  return inCity.find(h=>/Витя|Аня/.test(h.guests||''))||inCity[0]||active.find(h=>/Витя|Аня/.test(h.guests||''))||active[0]||null
}
function hotelPicker(){
  const selected=chosenPlaceHotel();
  return '<div class="cols"><label class="field">Расстояние от отеля<select id="place-hotel"><option value="">Автоматически по датам</option>'+eligibleHotels().map(h=>'<option value="'+esc(h.id)+'"'+(h.id===placeHotelId?' selected':'')+'>'+esc(h.title+' · '+h.city+' · '+shortDate(h.in)+'–'+shortDate(h.out))+'</option>').join('')+'</select></label><label class="field">Способ передвижения<select id="place-mode"><option value="WALK"'+(placeMode==='WALK'?' selected':'')+'>Пешком</option><option value="DRIVE"'+(placeMode==='DRIVE'?' selected':'')+'>На авто</option></select></label></div><p id="place-hotel-caption" class="sub">'+(selected?'Отель: '+esc(selected.title)+' · '+esc(selected.city):'Нет текущего отеля. Выберите отель для расчёта.')+'</p>'
}
function placeFacts(p,expanded=false){
  if(!p)return '';
  const rate=Number.isFinite(p.rating)?'<p>★ '+esc(p.rating)+(Number.isFinite(p.count)?' · '+esc(p.count)+' оценок':'')+'</p>':'';
  const hours=expanded&&Array.isArray(p.hours)&&p.hours.length?'<details><summary>Часы работы</summary><p class="muted">'+p.hours.map(esc).join('<br>')+'</p></details>':'';
  const attr=Array.isArray(p.attributions)?p.attributions.map(a=>esc(a.provider||'')).filter(Boolean).join(' · '):'';
  return '<div style="margin:9px 0;padding:10px;border:1px solid var(--line);border-radius:9px"><strong>'+esc(p.name||'Место')+'</strong><p class="muted">'+esc(p.address||'Адрес не указан')+'</p>'+rate+hours+'<p class="sub" style="margin-top:8px"><strong>Google Maps</strong>'+(attr?' · '+attr:'')+'</p></div>'
}
function routeKey(x){const h=chosenPlaceHotel();return x.id+'|'+(h?.id||'')+'|'+placeMode}
function distanceFacts(x){
  const r=placeRoute.get(routeKey(x));if(!r)return '';
  if(r.error)return '<p class="sub">'+esc(r.error)+'</p>';
  if(!Number.isFinite(r.meters)||!Number.isFinite(r.seconds))return '';
  const dist=r.meters<1000?Math.round(r.meters)+' м':new Intl.NumberFormat('ru',{maximumFractionDigits:1}).format(r.meters/1000)+' км';
  const min=Math.ceil(r.seconds/60),duration=min>=60?Math.floor(min/60)+' ч '+min%60+' мин':min+' мин';
  return '<p style="font-weight:700;margin:8px 0">'+dist+' · '+duration+' '+(r.mode==='WALK'?'пешком':'на авто')+'</p><p class="sub">Маршрут Google Maps · ориентировочно'+(r.mode==='WALK'?'; пешеходные маршруты могут не содержать всех тротуаров и переходов.':'')+'</p>'+(r.warnings||[]).map(w=>'<p class="sub">'+esc(w)+'</p>').join('')
}
function placeCard(x){
  const d=placeLive.get(x.id),url=checkedGoogleLink(x.mapUrl)||checkedGoogleLink(d?.mapsUrl)||maps([x.title,x.address,x.city].filter(Boolean).join(', '));
  const displayName=x.title==='Место по ссылке'&&d?.name?d.name:x.title;
  return '<strong>'+esc(displayName)+'</strong><p>'+esc(x.city)+' · '+esc(x.category)+'</p>'+(x.address?'<p class="muted">'+esc(x.address)+'</p>':'')+(x.note?'<p>'+esc(x.note)+'</p>':'')+placeFacts(d,true)+distanceFacts(x)+'<div class="actions">'+link('На карте',url)+(x.address?btn('Копировать адрес','copyplace',x.id):'')+(mapsConfigured()&&(x.placeId||x.mapUrl)?(placeBusy.has(x.id)?'<button disabled>Загрузка…</button>':btn(x.placeId?'Данные и расстояние':'Найти в Google Maps',x.placeId?'place-refresh':'place-resolve',x.id)):'')+'</div>'
}
function placeList(){const el=$('#saved-places');if(el)el.innerHTML=entries('places',items('places'),placeCard)}
function paintPlaceResults(){
  const el=$('#place-search-results');if(!el)return;
  if(placeDraft?.data){
    el.innerHTML=placeFacts(placeDraft.data,true)+'<p class="sub">Место выбрано. При сохранении запишется ссылка и идентификатор, данные Google будут подгружаться при просмотре.</p>';return
  }
  el.innerHTML=placeResults.length?'<p class="sub">Выберите точное место из результатов:</p>'+placeResults.map((p,i)=>placeFacts(p)+btn('Выбрать это место','place-choose',String(i))).join(''):'';
}
function showPlaces(){
  const all=items('places'),e=all.find(x=>x.id===editing.places)||{},manual=e.title==='Место по ссылке'?'':e.title||'';
  placeDraft=null;placeResults=[];placeLookupSerial++;
  const value=checkedGoogleLink(e.mapUrl)||'';
  dash.innerHTML='<h2>Избранные места</h2>'+note()+panel(e.id?'Изменить место':'Добавить место','<form data-form="places" id="place-form">'+field('Ссылка Google Maps','mapUrl','url',value,'maxlength="2000" placeholder="https://maps.app.goo.gl/…"')+select('Категория','category',[...new Set([...googlePlaceCats,e.category].filter(Boolean))],e.category||'Другое')+textArea('Комментарий','note',e.note)+'<input type="hidden" name="placeId" value="'+esc(checkedPlaceID(e.placeId)?e.placeId:'')+'"><div class="actions">'+btn('Получить данные Google Maps','place-search')+'</div><div id="place-search-status" class="sub" aria-live="polite"></div><div id="place-search-results"></div><details '+(!value&&e.id?'open':'')+'><summary>Название и адрес вручную (необязательно)</summary>'+field('Своё название','title','text',manual,'maxlength="150"')+field('Город','city','text',e.city||homeCityFor(today()),'maxlength="100"')+field('Адрес','address','text',e.address||'','maxlength="300"')+'</details><button class="primary">Сохранить</button></form>')+panel('Расстояние от проживания',hotelPicker())+panel('Сохранённые места','<div id="saved-places">'+entries('places',all,placeCard)+'</div>')+mapsSetup();
  $('#place-form').elements.mapUrl.addEventListener('change',()=>{
    const form=$('#place-form');if(!form)return;form.elements.placeId.value='';placeDraft=null;placeResults=[];placeLookupSerial++;
    paintPlaceResults();$('#place-search-status').textContent='';if(mapsConfigured()&&checkedGoogleLink(form.elements.mapUrl.value))lookupPlace();
  });
  $('#place-hotel').onchange=e=>{placeHotelId=e.target.value;placeRoute.clear();const h=chosenPlaceHotel();$('#place-hotel-caption').textContent=h?'Отель: '+h.title+' · '+h.city:'Нет текущего отеля. Выберите отель для расчёта.';placeList()};
  $('#place-mode').onchange=e=>{placeMode=e.target.value;placeRoute.clear();placeList()};
  $('#place-maps-config').onsubmit=connectMaps;
}
async function connectMaps(e){
  e.preventDefault();const form=e.currentTarget,status=$('#place-config-status'),endpoint=safeEndpoint(form.elements.endpoint.value),token=form.elements.token.value.trim()||(endpoint===mapsEndpoint?mapsToken:'');
  if(!endpoint||!token){status.textContent='Введите HTTPS-адрес и код доступа.';return}
  mapsEndpoint=endpoint;mapsToken=token;status.textContent='Проверяем соединение…';
  try{await mapsCall({action:'health'});save('maps-endpoint',endpoint);try{sessionStorage.setItem('trip-maps-access',token)}catch{};notice('Соединение с тестовым сервером установлено');if(current==='places'&&status.isConnected){status.textContent='Подключено. Теперь можно получать данные.';$('#place-config-summary').textContent='Google Maps · тестовый модуль подключён';form.elements.token.value='';placeList()}}
  catch(err){mapsToken='';try{sessionStorage.removeItem('trip-maps-access')}catch{};if(status.isConnected)status.textContent=err.message||'Не удалось подключиться.'}
}
async function lookupPlace(){
  const form=$('#place-form'),status=$('#place-search-status');if(!form||!status)return;
  const url=checkedGoogleLink(form.elements.mapUrl.value);if(!url){status.textContent='Вставьте корректную ссылку Google Maps.';return}
  if(!mapsConfigured()){status.textContent='Сначала подключите тестовый модуль в настройках ниже. Место можно сохранить по ссылке уже сейчас.';return}
  const seq=++placeLookupSerial;placeDraft=null;placeResults=[];form.elements.placeId.value='';paintPlaceResults();status.textContent='Получаем данные Google Maps…';
  try{const data=await mapsCall({action:'search',url,city:form.elements.city.value});
    if(current!=='places'||!form.isConnected||seq!==placeLookupSerial||url!==checkedGoogleLink(form.elements.mapUrl.value))return;
    placeResults=(data.places||[]).filter(p=>checkedPlaceID(p.id));status.textContent=placeResults.length?'':'Место не найдено. Проверьте ссылку или введите название вручную.';paintPlaceResults()
  }catch(err){if(form.isConnected&&seq===placeLookupSerial)status.textContent=err.message||'Не удалось получить данные.'}
}
function choosePlace(index){
  const p=placeResults[Number(index)],form=$('#place-form');if(!p||!form)return;
  const url=checkedGoogleLink(form.elements.mapUrl.value);if(!url)return;
  placeDraft={url,data:p};form.elements.placeId.value=p.id;placeResults=[];$('#place-search-status').textContent='';paintPlaceResults()
}
async function calculatePlaceRoute(x){
  const hotel=chosenPlaceHotel(),key=routeKey(x),mode=placeMode;
  if(!hotel){placeRoute.set(key,{error:'Выберите отель для расчёта маршрута.'});return}
  try{
    const data=await mapsCall({action:'route',placeId:x.placeId,hotel:{url:checkedGoogleLink(hotel.mapUrl),address:hotel.address||'',city:hotel.city||''},mode});
    placeRoute.set(key,data.route||{error:'Маршрут не найден.'})
  }catch(err){placeRoute.set(key,{error:err.message||'Не удалось рассчитать маршрут.'})}
}
async function refreshPlace(id,withDetails=true){
  const x=items('places').find(p=>p.id===id);if(!x||!checkedPlaceID(x.placeId)||placeBusy.has(id))return;
  placeBusy.add(id);placeList();
  try{
    if(withDetails){const data=await mapsCall({action:'search',placeId:x.placeId});const p=data.places?.[0];if(!p)throw Error('Место не найдено.');placeLive.set(id,p)}
    await calculatePlaceRoute(x);
  }catch(err){placeRoute.set(routeKey(x),{error:err.message||'Не удалось получить данные.'})}
  finally{placeBusy.delete(id);if(current==='places')placeList()}
}
function factor(c){return ['VND','UZS'].includes(c)?1:100}
function computeBalances(rows){const out={};for(const x of rows){if(!currencies.includes(x.currency)||!people.includes(x.payer)||!Array.isArray(x.split)||!Number.isFinite(Number(x.amount))||Number(x.amount)<=0)continue;const split=[...new Set(x.split.filter(p=>people.includes(p)))];if(!split.length)continue;const c=x.currency,b=out[c]||(out[c]=Object.fromEntries(people.map(p=>[p,0]))),n=Math.round(Number(x.amount)*factor(c));b[x.payer]+=n;const q=Math.floor(n/split.length),r=n%split.length;split.forEach((p,i)=>b[p]-=q+(i<r?1:0))}return out}
function transfers(b){const debt=people.filter(p=>b[p]<0).map(p=>[p,-b[p]]),cred=people.filter(p=>b[p]>0).map(p=>[p,b[p]]),out=[];let i=0,j=0;while(i<debt.length&&j<cred.length){const n=Math.min(debt[i][1],cred[j][1]);out.push([debt[i][0],cred[j][0],n]);debt[i][1]-=n;cred[j][1]-=n;if(!debt[i][1])i++;if(!cred[j][1])j++}return out}
const expenseTargets=['RUB','USD'];
let expenseFXDay='';
function expenseEquivalent(amount,from){
  if(!Number.isFinite(amount)||amount<=0||!currencies.includes(from))return '';
  return expenseTargets.filter(c=>c!==from).map(c=>{
    const v=convertFX(amount,from,c,rates?.rates);
    return c+': '+(Number.isFinite(v)?'≈ '+fmt(v,c):'—');
  }).join(' · ');
}
function expenseTotal(rows,c){
  if(!rows.length)return 0;
  let total=0;
  for(const x of rows){
    const v=convertFX(Number(x.amount),x.currency,c,rates?.rates);
    if(!Number.isFinite(v))return NaN;
    total+=v;
  }
  return total;
}
// Net opposing debts across all expense currencies, rounding only at the end.
function consolidatedBalances(byCurrency,base,fx){
  const exact=Object.fromEntries(people.map(p=>[p,0])),scale=factor(base);
  for(const [c,b] of Object.entries(byCurrency)){
    for(const p of people){
      if(!b[p])continue;
      const v=convertFX(b[p]/factor(c),c,base,fx)*scale;
      if(!Number.isFinite(v))return null;
      exact[p]+=v;
    }
  }
  const rounded=Object.fromEntries(people.map(p=>[p,Math.floor(exact[p])]));
  if(!Object.values(rounded).every(Number.isSafeInteger))return null;
  const remainder=-people.reduce((sum,p)=>sum+rounded[p],0);
  if(remainder<0||remainder>people.length)return null;
  const order=people.slice().sort((a,b)=>(exact[b]-rounded[b])-(exact[a]-rounded[a]));
  for(let i=0;i<remainder;i++)rounded[order[i]]++;
  return rounded;
}
function paintSettlement(all){
  const box=$('#expense-settlement');
  if(!box)return;
  if(!all.length){box.innerHTML='<p class="muted">Добавьте первый расход.</p>';return}
  const fx=rates?.rates,native=computeBalances(all);
  let base='RUB',other='USD',b=consolidatedBalances(native,base,fx);
  if(!b){base='USD';other='RUB';b=consolidatedBalances(native,base,fx)}
  if(!b){box.innerHTML='<p class="muted">Для общего расчёта нужны курсы всех валют с ненулевым балансом. Обновите курсы; исходные суммы доступны ниже.</p>';return}
  function money(n){
    const amount=n/factor(base),v=n===0?0:convertFX(amount,base,other,fx);
    return '<strong>'+fmt(amount,base)+'</strong><div class="muted">'+(Number.isFinite(v)?'≈ '+fmt(v,other):other+': курс недоступен')+'</div>';
  }
  const moves=transfers(b);
  box.innerHTML='<p class="sub">Общий баланс после зачёта встречных долгов</p>'+people.map(p=>'<div class="expense-balance"><span>'+esc(p)+'<span class="muted" style="display:block">'+(b[p]>0?'получить':b[p]<0?'доплатить':'без долга')+'</span></span><div style="text-align:right;overflow-wrap:anywhere" class="'+(b[p]>0?'positive':b[p]<0?'negative':'')+'">'+money(b[p])+'</div></div>').join('')+'<p class="sub">Кому и сколько перевести</p>'+(moves.length?moves.map(([a,z,n])=>'<div class="expense-balance"><strong>'+esc(a)+' → '+esc(z)+'</strong><div style="text-align:right;overflow-wrap:anywhere">'+money(n)+'</div></div>').join(''):'<p class="muted">Общих долгов нет.</p>')+'<p class="sub">Расчёт по последнему доступному курсу. Суммы в другой валюте — эквиваленты, а не дополнительные переводы. Выберите одну валюту оплаты.</p>';
}
function expenseFXLine(amount,from){
  return '<p class="muted" data-expense-amount="'+esc(amount)+'" data-expense-currency="'+esc(from)+'"></p>';
}
function paintExpensePreview(){
  const form=dash.querySelector('form[data-form="expenses"]'),preview=$('#expense-preview');
  if(!form||!preview)return;
  preview.textContent=expenseEquivalent(Number(form.elements.amount.value),form.elements.currency.value);
  preview.hidden=!preview.textContent;
}
function paintExpenseFX(){
  const date=$('#expense-fx-date'),sum=$('#expense-total');
  if(!date||!sum)return;
  const ts=Number(rates?.time_last_update_unix);
  date.textContent=Number.isFinite(ts)&&ts>0?'Курс от '+new Date(ts*1000).toLocaleString('ru-RU')+(rates.cached?' · сохранённые курсы':'')+(fxError?' · '+fxError:''):(fxError||'Загружаем актуальные курсы…');
  const all=items('expenses').filter(x=>validEntry('expenses',x));
  sum.innerHTML=expenseTargets.map(c=>{
    const v=expenseTotal(all,c);
    return '<div style="min-width:0;flex:1"><div class="muted">'+(c==='RUB'?'В рублях · RUB':'В долларах · USD')+'</div><div class="result">'+(Number.isFinite(v)?fmt(v,c):'—')+'</div></div>';
  }).join('');
  for(const el of dash.querySelectorAll('[data-expense-amount]')){
    el.textContent=expenseEquivalent(Number(el.dataset.expenseAmount),el.dataset.expenseCurrency);
    el.hidden=!el.textContent;
  }
  paintSettlement(all);
  paintExpensePreview();
}
function showExpenses(){expenseFXDay=today();const all=items('expenses'),e=all.find(x=>x.id===editing.expenses)||{},b=computeBalances(all);let balance='';for(const c of Object.keys(b)){const total=all.filter(x=>x.currency===c).reduce((s,x)=>s+Number(x.amount),0);balance+='<h3>'+esc(c)+' · всего '+fmt(total,c)+'</h3>'+expenseFXLine(total,c)+people.map(p=>'<div class="expense-balance"><span>'+p+'</span><strong class="'+(b[c][p]>0?'positive':b[c][p]<0?'negative':'')+'">'+fmt(b[c][p]/factor(c),c)+'</strong></div>').join('')+'<p class="sub">Кому перевести</p>'+ (transfers(b[c]).map(([a,z,n])=>'<p>'+a+' → '+z+': <strong>'+fmt(n/factor(c),c)+'</strong></p>'+expenseFXLine(n/factor(c),c)).join('')||'<p class="muted">Все рассчитались.</p>')+'<hr>'}
dash.innerHTML='<h2>Совместные расходы</h2>'+note()+panel('Всего потрачено · эквивалент','<div id="expense-total" style="display:flex;flex-wrap:wrap;gap:12px" aria-live="polite"></div><p id="expense-fx-date" class="sub" aria-live="polite"></p><div class="actions">'+btn('Обновить курсы','fx-refresh')+'</div><p class="sub">Пересчёт по последнему доступному курсу <a href="https://www.exchangerate-api.com/" target="_blank" rel="noopener">ExchangeRate-API</a>. Суммы приблизительные; исходные расходы не изменяются.</p>')+panel(e.id?'Изменить расход':'Добавить расход','<form data-form="expenses">'+field('Описание','title','text',e.title||'','required maxlength="150"')+'<div class="cols">'+field('Сумма','amount','number',e.amount||'','required min="0.01" max="1000000000" step="0.01"')+select('Валюта','currency',currencies,e.currency||tripCurrency())+'</div><p id="expense-preview" class="muted" aria-live="polite" hidden></p>'+select('Кто оплатил','payer',people,e.payer||people[0])+field('Дата','date','date',e.date||today(),'required')+'<p class="sub">На кого разделить поровну</p><div class="checkboxes">'+people.map(p=>'<label><input type="checkbox" name="split" value="'+p+'" '+((e.split||people).includes(p)?'checked':'')+'>'+p+'</label>').join('')+'</div><div class="actions"><button class="primary">Сохранить</button></div></form>')+panel('Кто кому должен · все валюты','<div id="expense-settlement" aria-live="polite"></div>')+panel('Справочно · по исходным валютам','<p class="sub">Отдельные балансы без взаимозачёта между валютами. Если используете общий расчёт выше, отдельно эти суммы переводить не нужно.</p>'+(balance||'<p class="muted">Добавьте первый расход.</p>'))+panel('История',entries('expenses',all.slice().sort((a,b)=>b.date.localeCompare(a.date)),x=>'<strong>'+esc(x.title)+' · '+fmt(Number(x.amount),x.currency)+'</strong>'+expenseFXLine(x.amount,x.currency)+'<p class="muted">'+shortDate(x.date)+' · оплатил(а) '+esc(x.payer)+' · делим: '+esc(x.split.join(', '))+'</p>'));
const form=dash.querySelector('form[data-form="expenses"]');
form.elements.amount.addEventListener('input',paintExpensePreview);
form.elements.currency.addEventListener('change',paintExpensePreview);
paintExpenseFX();loadFX(false)}
async function fetchJSON(url){const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),12000);try{const r=await fetch(url,{signal:ctrl.signal,cache:'no-store'});if(!r.ok)throw Error('HTTP '+r.status);return await r.json()}finally{clearTimeout(timer)}}
function weatherText(n){return n===0?'Ясно':n<=2?'Переменная облачность':n===3?'Облачно':n<=48?'Туман':n<=57?'Морось':n<=67?'Дождь':n<=77?'Снег':n<=82?'Ливень':n<=86?'Снегопад':'Гроза'}
function defaultWeather(){const d=today();return d<'2026-12-24'?'Бангкок':d<'2027-01-02'?'Дананг':'Хошимин'}
let weatherCity=defaultWeather();
function showWeather(){dash.innerHTML='<h2>Прогноз погоды</h2>'+panel('Город','<label class="field">Выбрать город<select id="weather-city">'+options(cities.map(c=>c[0]),weatherCity)+'</select></label><div class="actions">'+btn('Обновить','weather-refresh')+'</div>')+'<div id="weather-data"><p class="sub">Загрузка прогноза…</p></div><p class="sub">Данные: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a>. Прогноз на 7 дней, время города. Для дальних дат прогноз появится позже.</p>';$('#weather-city').onchange=e=>{weatherCity=e.target.value;loadWeather(false)};loadWeather(false)}
function paintWeather(data,cache){const box=$('#weather-data');if(!box)return;const d=data.daily;if(!d||!Array.isArray(d.time))throw Error('bad forecast');box.innerHTML=panel('Сейчас в '+weatherCity,'<div class="result">'+Math.round(data.current.temperature_2m)+' °C</div><p>'+weatherText(data.current.weather_code)+' · ветер '+Math.round(data.current.wind_speed_10m)+' км/ч</p><p class="sub">'+(cache?'Сохранённый прогноз, может быть устаревшим':'Обновлено: '+esc(data.current.time.replace('T',' ')))+'</p>')+panel('Ближайшие 7 дней','<div class="forecast">'+d.time.map((day,i)=>'<div><strong>'+shortDate(day)+'</strong><p>'+Math.round(d.temperature_2m_max[i])+'° / '+Math.round(d.temperature_2m_min[i])+'°</p><p class="sub">'+weatherText(d.weather_code[i])+'</p><p class="sub">Осадки '+(d.precipitation_probability_max[i]??'—')+'%</p></div>').join('')+'</div>')}
async function loadWeather(force){const city=cities.find(c=>c[0]===weatherCity),version=++requestVersion,k='weather-'+city[0],cached=read(k,null);if(cached&&!force&&Date.now()-cached.saved<1800000){try{paintWeather(cached.data,false);return}catch(e){}}const box=$('#weather-data');if(box)box.innerHTML='<p class="sub">Загрузка прогноза…</p>';try{const params=new URLSearchParams({latitude:city[2],longitude:city[3],current:'temperature_2m,weather_code,wind_speed_10m',daily:'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',timezone:city[1],forecast_days:'7'});const d=await fetchJSON('https://api.open-meteo.com/v1/forecast?'+params);if(!d.daily||!d.current)throw Error('invalid forecast');save(k,{saved:Date.now(),data:d});if(current==='weather'&&version===requestVersion)paintWeather(d,false)}catch(e){if(current!=='weather'||version!==requestVersion)return;if(cached){try{paintWeather(cached.data,true);return}catch(e){}}$('#weather-data').innerHTML='<p class="panel">Прогноз недоступен. Проверьте интернет и нажмите «Обновить».</p>'}}
const fxMeta={THB:['🇹🇭','Тайский бат'],VND:['🇻🇳','Вьетнамский донг'],RUB:['🇷🇺','Российский рубль'],USD:['🇺🇸','Доллар США'],EUR:['🇪🇺','Евро'],CHF:['🇨🇭','Швейцарский франк'],CNY:['🇨🇳','Китайский юань'],KZT:['🇰🇿','Казахстанский тенге'],UZS:['🇺🇿','Узбекский сум']};
function tripCurrency(d=today()){return d<'2026-12-18'?'RUB':d<'2026-12-24'?'THB':d<'2027-01-11'?'VND':'RUB'}
function currencyOrder(local){return [...new Set(['RUB',local,'THB','VND','USD','EUR','CHF','CNY','KZT','UZS'])]}
let fxFrom=tripCurrency(),fxAmount='1000',fxManual=false,fxLastDay='',fxError='';
function fxNumber(v){const s=String(v).trim().replace(/\s/g,'').replace(',','.');return s!==''&&/^\d*\.?\d+$/.test(s)?Number(s):NaN}
function fxOptions(local){return currencyOrder(local).map(c=>'<option value="'+c+'"'+(c===fxFrom?' selected':'')+'>'+fxMeta[c][0]+' '+c+' · '+fxMeta[c][1]+'</option>').join('')}
function showCurrency(){const day=today(),local=tripCurrency(day);if(!fxManual||(fxLastDay&&fxLastDay!==day)){fxFrom=local;fxManual=false}fxLastDay=day;dash.innerHTML='<h2>Конвертер валют</h2>'+panel('Введите сумму','<label class="field">Валюта суммы<select id="fx-from">'+fxOptions(local)+'</select></label><label class="field">Сумма<input id="fx-amount" type="text" inputmode="decimal" autocomplete="off" value="'+esc(fxAmount)+'" style="font-size:28px;font-weight:700" placeholder="0"></label><div class="actions">'+btn('100','fx-amount','100')+btn('1 000','fx-amount','1000')+btn('10 000','fx-amount','10000')+btn('Местная валюта','fx-local')+'</div><div class="top" style="margin-top:10px;align-items:center"><p id="fx-date" class="sub" aria-live="polite"></p>'+btn('Обновить курсы','fx-refresh')+'</div>')+panel('В остальных валютах','<div id="fx-result" aria-live="polite"></div>')+'<p class="sub">Нажмите на строку результата, чтобы сделать эту валюту исходной, сохранив эквивалент суммы. Курсы: <a href="https://www.exchangerate-api.com/" target="_blank" rel="noopener">ExchangeRate-API</a>. Курсы обновляются ежедневно; фактический курс банка или обменника может отличаться.</p>';$('#fx-amount').addEventListener('input',()=>{fxAmount=$('#fx-amount').value;paintFX()});$('#fx-from').addEventListener('change',()=>{fxFrom=$('#fx-from').value;fxManual=true;paintFX()});paintFX();loadFX(false)}
function validRate(r,c){return typeof r?.[c]==='number'&&Number.isFinite(r[c])&&r[c]>0}
function convertFX(amount,from,to,r){return from===to?amount:validRate(r,from)&&validRate(r,to)?amount*r[to]/r[from]:NaN}
function rateText(v){return new Intl.NumberFormat('ru-RU',{maximumSignificantDigits:6}).format(v)}
function paintFX(){const el=$('#fx-result'),date=$('#fx-date');if(!el||!date)return;const r=rates?.rates,a=fxNumber(fxAmount),local=tripCurrency(),valid=Number.isFinite(a)&&a>=0&&a<=1e15;const ts=Number(rates?.time_last_update_unix);date.textContent=Number.isFinite(ts)&&ts>0?'Курсы поставщика: '+new Date(ts*1000).toLocaleString('ru-RU')+(rates.cached?' · сохранённые':'')+(fxError?' · '+fxError:''):(fxError||'Загружаем актуальные курсы…');if(!valid){el.innerHTML='<p class="muted">Введите корректную неотрицательную сумму.</p>';return}el.innerHTML=currencyOrder(local).filter(c=>c!==fxFrom).map(c=>{const value=convertFX(a,fxFrom,c,r),unit=convertFX(1,fxFrom,c,r),ok=Number.isFinite(value),top=c===local||c==='RUB';return '<button type="button" class="entry" data-action="fx-select" data-key="'+c+'" '+(!ok?'disabled ':'')+'style="width:100%;display:flex;align-items:center;text-align:left;gap:12px;padding:13px 10px;margin:6px 0;border:1px solid '+(top?'var(--accent)':'var(--line)')+';background:'+(top?'var(--soft)':'var(--card)')+';border-radius:11px"><span style="font-size:24px">'+fxMeta[c][0]+'</span><span style="flex:1;min-width:0"><strong>'+c+(c===local?' · местная':'')+'</strong><span class="muted" style="display:block">'+fxMeta[c][1]+'</span><span class="muted" style="display:block">'+(Number.isFinite(unit)?'1 '+fxFrom+' = '+rateText(unit)+' '+c:'Курс недоступен')+'</span></span><strong style="text-align:right;font-size:clamp(15px,4vw,21px);font-variant-numeric:tabular-nums;overflow-wrap:anywhere;max-width:48%">'+(ok?fmt(value,c):'—')+'</strong></button>'}).join('')}
function paintActiveFX(){if(current==='expenses')paintExpenseFX();else if(current==='currency')paintFX();else if(current==='home')paintHomeFX()}
async function loadFX(force){const version=++requestVersion,cached=read('fx',null);fxError='';if(cached?.data?.rates){rates={...cached.data,cached:true};paintActiveFX();const age=Date.now()-cached.saved;const next=Number(cached.data.time_next_update_unix)*1000;if(!force&&age>=0&&age<3600000&&validRate(cached.data.rates,'CHF')&&(!Number.isFinite(next)||next>Date.now()))return}try{const d=await fetchJSON('https://open.er-api.com/v6/latest/USD');if(d.result!=='success'||!currencies.some(c=>validRate(d.rates,c)))throw Error('invalid rates');save('fx',{saved:Date.now(),data:d});if((current==='currency'||current==='expenses'||current==='home')&&version===requestVersion){rates=d;paintActiveFX()}}catch(e){if((current==='currency'||current==='expenses'||current==='home')&&version===requestVersion){if(rates)rates.cached=true;fxError=rates?'Не удалось обновить':'Нет подключения к курсам';paintActiveFX();notice('Не удалось обновить курсы')}}}
function selectFX(c){if(!currencies.includes(c))return;const v=convertFX(fxNumber(fxAmount),fxFrom,c,rates?.rates);if(!Number.isFinite(v))return;fxFrom=c;fxManual=true;fxAmount=String(Number(v.toPrecision(14)));$('#fx-from').value=c;$('#fx-amount').value=fxAmount;paintFX()}
function refreshFXDay(){const d=today();if(current==='currency'&&d!==fxLastDay)showCurrency();if(current==='expenses'&&d!==expenseFXDay){expenseFXDay=d;loadFX(false)}}
setInterval(refreshFXDay,30000);
function validEntry(k,x){if(!x||typeof x!=='object'||typeof x.id!=='string'||x.id.length>120||typeof x.title!=='string'||!x.title.trim()||x.title.length>200)return false;if(k==='expenses')return currencies.includes(x.currency)&&people.includes(x.payer)&&typeof x.amount==='number'&&Number.isFinite(x.amount)&&x.amount>0&&x.amount<=1e9&&safeDate(x.date)&&Array.isArray(x.split)&&x.split.length>0&&x.split.every(p=>people.includes(p));if(k==='hotels')return typeof x.city==='string'&&typeof x.in==='string'&&typeof x.out==='string'&&(!x.in||safeDate(x.in))&&(!x.out||safeDate(x.out))&&(!x.in||!x.out||x.out>=x.in);if(k==='places')return typeof x.city==='string'&&typeof x.category==='string'&&(!x.mapUrl||!!checkedGoogleLink(x.mapUrl))&&(!x.placeId||checkedPlaceID(x.placeId));return safeDate(x.date)}
function storeForm(form){const k=form.dataset.form,fd=new FormData(form),x=Object.fromEntries(fd.entries());x.id=editing[k]||id();x.updated=Date.now();let selectedPlace=null;if(k==='places'){x.title=x.title.trim();x.mapUrl=x.mapUrl.trim();if(x.mapUrl){const url=checkedGoogleLink(x.mapUrl);if(!url){notice('Допустимы только ссылки Google Maps');return}x.mapUrl=url;if(!x.title)x.title='Место по ссылке'}else if(!x.title){notice('Вставьте ссылку или укажите название');return}if(placeDraft?.url===x.mapUrl&&placeDraft.data.id===x.placeId)selectedPlace=placeDraft.data;if(!x.mapUrl||!checkedPlaceID(x.placeId))delete x.placeId}if(k==='expenses'){x.amount=Number(x.amount);x.split=fd.getAll('split');if(factor(x.currency)===1&&!Number.isInteger(x.amount)){notice('Для этой валюты укажите целую сумму');return}}if(!validEntry(k,x)){notice('Проверьте даты, сумму и участников');return}const all=items(k).filter(a=>a.id!==x.id);all.push(x);save(k,all);delete editing[k];if(k==='places'){placeLive.delete(x.id);for(const key of placeRoute.keys())if(key.startsWith(x.id+'|'))placeRoute.delete(key);if(selectedPlace)placeLive.set(x.id,selectedPlace)}setView(current);notice(storageFailed?'Сохранено только в памяти':'Сохранено');if(k==='places'&&selectedPlace&&mapsConfigured())refreshPlace(x.id,false)}
function exportData(){const data={version:1,exportedAt:new Date().toISOString(),data:Object.fromEntries(keys.map(k=>[k,items(k)]))};const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='travel-data-'+today()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);notice('Файл данных подготовлен')}
async function importData(file){if(!file)return;try{if(file.size>2e6)throw Error('too large');const p=JSON.parse(await file.text());if(p.version!==1||!p.data||!keys.every(k=>Array.isArray(p.data[k])&&p.data[k].every(x=>validEntry(k,x))))throw Error('invalid format');for(const k of keys){const map=new Map(items(k).map(x=>[x.id,x]));for(const x of p.data[k]){const old=map.get(x.id);if(!old||Number(x.updated||0)>Number(old.updated||0))map.set(x.id,x)}save(k,[...map.values()])}notice('Данные объединены');setView(current)}catch(e){notice('Не удалось импортировать: неверный формат файла')}}
function showMore(){dash.innerHTML='<h2>Настройки и данные</h2>'+panel('Установить на телефон','<p>Для быстрого доступа добавьте приложение на домашний экран. Расписание и сохранённые записи работают офлайн после первого успешного открытия.</p><div class="actions">'+btn('Установить приложение','install')+'</div><p class="sub">iPhone: откройте ссылку в Safari → Поделиться → На экран «Домой». Android: Chrome → меню → Установить приложение / Добавить на главный экран. Из Telegram сначала откройте во внешнем браузере.</p>')+panel('Обмен данными','<p>Экспортируйте записи об отелях, расходах, местах и событиях в JSON и передайте файл участникам через Telegram. Импорт объединяет записи по идентификатору, более свежая версия заменяет старую. Удаления не синхронизируются; удаляйте запись на каждом устройстве при необходимости.</p><div class="actions">'+btn('Экспорт JSON','export')+'</div><label class="field">Импорт JSON<input type="file" id="import-file" accept=".json,application/json"></label><p class="sub">Файл может содержать личные записи. Не публикуйте его в открытом доступе.</p>')+panel('Версия','<p>Travel Planner · 4.13-demo</p><p class="sub">GitHub Pages · статический сайт. Онлайн-погода, курсы и трекер требуют интернет.</p><div class="actions">'+btn('Обновить страницу','reload')+'</div>');$('#import-file').onchange=e=>importData(e.target.files[0])}
dash.addEventListener('submit',e=>{const f=e.target.closest('form[data-form]');if(!f)return;e.preventDefault();storeForm(f)});
dash.addEventListener('click',async e=>{const b=e.target.closest('[data-action]');if(!b)return;const a=b.dataset.action,k=b.dataset.key;
if(a==='place-search'){lookupPlace();return}
if(a==='place-choose'){choosePlace(k);return}
if(a==='place-refresh'){refreshPlace(k);return}
if(a==='place-resolve'){editing.places=k;showPlaces();dash.scrollIntoView({block:'start'});lookupPlace();return}
if(a==='maps-disconnect'){mapsToken='';mapsEndpoint='';save('maps-endpoint','');try{sessionStorage.removeItem('trip-maps-access')}catch{};placeLive.clear();placeRoute.clear();showPlaces();return}
if(a==='home-day'){homeDate=k;paintHomeCalendar();dash.querySelector('[data-action="home-day"][data-key="'+k+'"]')?.focus({preventScroll:true});return}
if(a==='home-prev'||a==='home-next'){changeHomeMonth(a==='home-prev'?-1:1);return}
if(a==='home-today'){homeDate=today();homeMonth=homeDate.slice(0,7);paintHomeCalendar();return}
if(a==='home-weather-refresh'){loadHomeWeather(true);return}
if(a==='home-add'){calendarDate=k;delete editing.plans;setView('calendar');dash.scrollIntoView({block:'start'});return}
if(a==='home-converter'){fxFrom=homeFXSide==='rub'?'RUB':homeFXLocal;const v=fxNumber(homeFXAmount);fxAmount=Number.isFinite(v)&&v>=0&&v<=1e15?homeFXAmount:'';fxManual=true;fxLastDay=today();setView('currency');return}
if(a.startsWith('edit:')){editing[a.split(':')[1]]=k;setView(current);dash.scrollIntoView({block:'start'});return}
if(a.startsWith('delete:')){const c=a.split(':')[1];if(confirm('Удалить запись?')){save(c,items(c).filter(x=>x.id!==k));delete editing[c];setView(current)}return}
if(a==='copyhotel'||a==='copyplace'){const x=items(a==='copyhotel'?'hotels':'places').find(x=>x.id===k);if(x?.address)copy(x.address)}
if(a==='copymaphotel'){const x=items('hotels').find(x=>x.id===k);if(x?.mapUrl)copy(hotelMap(x))}
if(a==='weather-refresh')loadWeather(true);if(a==='fx-refresh')loadFX(true);if(a==='fx-select')selectFX(k);if(a==='fx-amount'){fxAmount=k;$('#fx-amount').value=k;paintFX()}if(a==='fx-local'){fxFrom=tripCurrency();fxManual=false;$('#fx-from').value=fxFrom;paintFX()}
if(a==='export')exportData();if(a==='reload')location.reload();if(a==='install'){if(installPrompt){await installPrompt.prompt();installPrompt=null}else notice('Откройте меню браузера → Добавить на главный экран')}}
);
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e});
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').then(reg=>{reg.update().catch(()=>{})}).catch(()=>{});
seedHotels();
setView('home');
})();