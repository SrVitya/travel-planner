// Prototype only. Configure GOOGLE_MAPS_DEMO_KEY and TRAVEL_MAPS_TOKEN as Worker secrets.
const ORIGIN = 'https://srvitya.github.io';
const SHORT = new Set(['maps.app.goo.gl','goo.gl']);
const LONG = new Set(['www.google.com','maps.google.com','google.com','www.google.co.th','maps.google.co.th','www.google.com.vn','maps.google.com.vn']);
const HEADERS = {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization','Vary':'Origin'};
class ClientError extends Error { constructor(message, status=400){super(message);this.status=status;} }
function out(body,status=200){return new Response(JSON.stringify(body),{status,headers:HEADERS})}
function goodID(id){return typeof id==='string' && /^[A-Za-z0-9_-]{5,300}$/.test(id)}
function text(value, max=500){return typeof value==='string'?value.trim().slice(0,max):''}
function coords(lat,lng){
  lat=Number(lat);lng=Number(lng);
  return Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180?{latitude:lat,longitude:lng}:null
}
function mapsURL(value){
  let u; try{u=new URL(value)}catch{throw new ClientError('Вставьте ссылку Google Maps.')}
  if(u.protocol!=='https:'||u.username||u.password||u.port||(!SHORT.has(u.hostname)&&!LONG.has(u.hostname)))throw new ClientError('Поддерживаются только ссылки Google Maps HTTPS.');
  if(u.hostname==='goo.gl'&&!u.pathname.startsWith('/maps/'))throw new ClientError('Поддерживаются только ссылки Google Maps.');
  if(LONG.has(u.hostname)&&!u.pathname.startsWith('/maps')&&!u.hostname.startsWith('maps.google.'))throw new ClientError('Это не ссылка Google Maps.');
  return u;
}
function parseLink(u){
  let path=u.pathname;try{path=decodeURIComponent(path)}catch{}
  const q=u.searchParams.get('query')||u.searchParams.get('q')||'';
  const id=u.searchParams.get('query_place_id')||u.searchParams.get('place_id')||(q.match(/^place_id:(.+)$/)||[])[1];
  if(goodID(id))return {placeId:id};
  let pin=(path+u.search).match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  let literal=q.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  const point=pin?coords(pin[1],pin[2]):literal?coords(literal[1],literal[2]):null;
  const place=(path.match(/\/(?:place|search)\/([^/]+)/)||[])[1]||'';
  const query=text((literal?'':q)||place.replace(/\+/g,' '));
  return {query,point};
}
async function resolveLink(value){
  let u=mapsURL(value);
  for(let i=0;i<5&&SHORT.has(u.hostname);i++){
    // Follow only HTTP redirects of approved Maps short-link hosts. Never read page HTML.
    const r=await fetch(u.href,{method:'GET',redirect:'manual',headers:{'Accept':'text/html'},signal:AbortSignal.timeout(8000)});
    const loc=r.headers.get('Location');try{await r.body?.cancel()}catch{}
    if(r.status<300||r.status>=400||!loc)throw new ClientError('Не удалось раскрыть короткую ссылку. Откройте её в Google Maps и скопируйте полный адрес.');
    u=mapsURL(new URL(loc,u).href);
  }
  if(SHORT.has(u.hostname))throw new ClientError('Слишком много перенаправлений.');
  return parseLink(u);
}
const fields='id,displayName,formattedAddress,location,rating,userRatingCount,regularOpeningHours,googleMapsUri,attributions';
async function google(env,url,mask,body){
  const headers={'X-Goog-Api-Key':env.GOOGLE_MAPS_DEMO_KEY,'X-Goog-FieldMask':mask,'Content-Type':'application/json'};
  const r=await fetch(url,{method:body?'POST':'GET',headers,...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(12000)});
  if(r.status===429)throw new ClientError('Лимит Google Maps исчерпан. Попробуйте завтра.',429);
  if(r.status===401||r.status===403)throw new ClientError('Google Maps отклонил ключ или эта функция недоступна для Demo Key.',502);
  if(r.status===404)throw new ClientError('Место не найдено. Проверьте ссылку.',404);
  if(!r.ok)throw new ClientError('Google Maps не смог обработать запрос. Попробуйте позже.',502);
  return r.json();
}
function publicPlace(p){
  return {id:p.id,name:p.displayName?.text||'',address:p.formattedAddress||'',location:p.location||null,rating:p.rating??null,count:p.userRatingCount??null,hours:p.regularOpeningHours?.weekdayDescriptions||[],mapsUrl:p.googleMapsUri||'',attributions:p.attributions||[]};
}
async function details(env,id){
  if(!goodID(id))throw new ClientError('Некорректный идентификатор места.');
  return publicPlace(await google(env,'https://places.googleapis.com/v1/places/'+encodeURIComponent(id),fields));
}
async function search(env, data){
  if(goodID(data.placeId))return [await details(env,data.placeId)];
  const loc=await resolveLink(text(data.url,2000));
  if(loc.placeId)return [await details(env,loc.placeId)];
  if(!loc.query)throw new ClientError('В ссылке нет названия заведения. Откройте его карточку в Google Maps и скопируйте ссылку оттуда.');
  const query=loc.query+(loc.point?'':data.city?' '+text(data.city,100):'');
  const body={textQuery:query,languageCode:'ru',pageSize:3,...(loc.point?{locationBias:{circle:{center:loc.point,radius:300}}}:{})};
  const r=await google(env,'https://places.googleapis.com/v1/places:searchText',fields.split(',').map(f=>'places.'+f).join(','),body);
  return (r.places||[]).filter(p=>goodID(p.id)).map(publicPlace);
}
async function hotelWaypoint(hotel){
  if(hotel?.url){
    const loc=await resolveLink(text(hotel.url,2000));
    if(loc.placeId)return {placeId:loc.placeId};
    if(loc.point)return {location:{latLng:loc.point}};
    // A long map link without an exact pin can still identify an address or named hotel.
    if(loc.query)return {address:[loc.query,text(hotel.city,100)].filter(Boolean).join(', ')};
  }
  const address=text(hotel?.address,350);
  if(!address)throw new ClientError('У отеля нет точного адреса или ссылки на карту. Заполните их в разделе «Отели».');
  return {address:[address,text(hotel?.city,100)].filter(Boolean).join(', ')};
}
async function route(env,data){
  if(!goodID(data.placeId))throw new ClientError('Сначала выберите место из результатов поиска.');
  const origin=await hotelWaypoint(data.hotel);
  const travelMode=data.mode==='WALK'?'WALK':'DRIVE';
  const r=await google(env,'https://routes.googleapis.com/directions/v2:computeRoutes','routes.distanceMeters,routes.duration,routes.warnings',{origin,destination:{placeId:data.placeId},travelMode,languageCode:'ru',units:'METRIC'});
  const first=r.routes?.[0];
  if(!first)throw new ClientError('Маршрут между этими точками не найден.',404);
  return {meters:first.distanceMeters??0,seconds:Number.parseFloat(first.duration),warnings:first.warnings||[],mode:travelMode};
}
export default {async fetch(req,env){
  if(req.headers.get('Origin')!==ORIGIN)return out({error:'Доступ запрещён.'},403);
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:HEADERS});
  if(req.method!=='POST')return out({error:'Требуется POST.'},405);
  if(!env.GOOGLE_MAPS_DEMO_KEY||!env.TRAVEL_MAPS_TOKEN||env.TRAVEL_MAPS_TOKEN.length<24)return out({error:'Сервер ещё не настроен.'},503);
  if(req.headers.get('Authorization')!=='Bearer '+env.TRAVEL_MAPS_TOKEN)return out({error:'Неверный код доступа.'},401);
  try{
    const raw=await req.text();if(raw.length>6000)throw new ClientError('Слишком большой запрос.',413);
    let data;try{data=JSON.parse(raw)}catch{throw new ClientError('Некорректный запрос.')}
    if(data?.action==='health')return out({ok:true});
    if(data?.action==='search')return out({places:await search(env,data)});
    if(data?.action==='route')return out({route:await route(env,data)});
    throw new ClientError('Неизвестная операция.');
  }catch(e){return out({error:e instanceof ClientError?e.message:'Не удалось связаться с Google Maps. Проверьте интернет.'},e instanceof ClientError?e.status:502)}
}};
