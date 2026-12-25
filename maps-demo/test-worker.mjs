import worker from './worker.mjs';
import assert from 'node:assert/strict';
const origin='https://srvitya.github.io';
const token='test-only-token-that-is-long-enough';
const env={GOOGLE_MAPS_DEMO_KEY:'test-only-key',TRAVEL_MAPS_TOKEN:token};
let calls=[];
globalThis.fetch=async (url,opt={})=>{
  url=String(url); calls.push({url,opt});
  if(url==='https://maps.app.goo.gl/test')return new Response(null,{status:302,headers:{Location:'https://www.google.com/maps/place/Test+Cafe/data=!3d16.5!4d108.1'}});
  if(url==='https://maps.app.goo.gl/hotel')return new Response(null,{status:302,headers:{Location:'https://www.google.com/maps/place/Hotel/data=!3d16.1!4d108.2'}});
  if(url==='https://maps.app.goo.gl/bad')return new Response(null,{status:302,headers:{Location:'https://127.0.0.1/'}});
  if(url==='https://places.googleapis.com/v1/places:searchText')return Response.json({places:[{id:'ChIJTest123',displayName:{text:'Cafe'},formattedAddress:'Test road',rating:4.5}]});
  if(url==='https://places.googleapis.com/v1/places/ChIJTest123')return Response.json({id:'ChIJTest123',displayName:{text:'Cafe'},formattedAddress:'Test road'});
  if(url==='https://routes.googleapis.com/directions/v2:computeRoutes')return Response.json({routes:[{distanceMeters:1500,duration:'900s'}]});
  throw Error('unexpected external request: '+url)
}
const req=(body,auth=token,site=origin)=>new Request('https://test.worker.dev',{method:'POST',headers:{Origin:site,Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:JSON.stringify(body)});
assert.equal((await worker.fetch(req({action:'health'},'invalid'),env)).status,401);
assert.equal((await worker.fetch(req({action:'health'},token,'https://evil.example'),env)).status,403);
assert.equal((await worker.fetch(req({action:'health'}),{})).status,503);
assert.equal(calls.length,0);
let r=await worker.fetch(req({action:'search',url:'https://maps.app.goo.gl/test'}),env);
assert.equal(r.status,200);assert.equal((await r.json()).places[0].id,'ChIJTest123');
assert.equal(JSON.parse(calls.at(-1).opt.body).locationBias.circle.center.latitude,16.5);
assert.equal(calls.at(-1).opt.headers['X-Goog-Api-Key'],env.GOOGLE_MAPS_DEMO_KEY);
r=await worker.fetch(req({action:'search',url:'https://www.google.com/maps/search/?api=1&query=Test&query_place_id=ChIJTest123'}),env);
assert.equal((await r.json()).places[0].id,'ChIJTest123');
r=await worker.fetch(req({action:'route',hotel:{url:'https://maps.app.goo.gl/hotel',city:'Дананг'},placeId:'ChIJTest123',mode:'WALK'}),env);
assert.equal(r.status,200);assert.equal((await r.json()).route.seconds,900);
assert.equal(JSON.parse(calls.at(-1).opt.body).origin.location.latLng.longitude,108.2);
r=await worker.fetch(req({action:'search',url:'https://maps.app.goo.gl/bad'}),env);assert.equal(r.status,400);
assert(!calls.some(x=>x.url.includes('127.0.0.1')));
r=await worker.fetch(req({action:'search',url:'https://example.org'}),env);assert.equal(r.status,400);
console.log('PASS: authentication, CORS, no key in response, short link resolution, place details, route coordinates, blocked redirect and external URL');
