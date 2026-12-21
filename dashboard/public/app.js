const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
let state = null;
let selectedTemplate = 'gold';
const templates = {
  gold:{color:'gold',chatColor:'gold',symbol:'✦',label:'Golden hour'},
  aqua:{color:'aqua',chatColor:'aqua',symbol:'❋',label:'Cool breeze'},
  berry:{color:'berry',chatColor:'light_purple',symbol:'✿',label:'Berry bold'},
  mint:{color:'mint',chatColor:'green',symbol:'❈',label:'Mint condition'},
};
function toast(text,error=false){const el=$('#toast');el.textContent=text;el.classList.toggle('error',error);el.classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove('show'),2800)}
async function api(url,options={}){const response=await fetch(url,{...options,headers:{'Content-Type':'application/json',...(options.headers||{})}});const data=await response.json();if(!response.ok)throw new Error(data.error||'Request failed');return data}
function setPage(name){$$('.page').forEach(el=>el.classList.toggle('active',el.id===`page-${name}`));$$('.nav-item').forEach(el=>el.classList.toggle('active',el.dataset.page===name));window.scrollTo({top:0,behavior:'smooth'});if(name==='map')refreshMap()}
document.addEventListener('click',e=>{const btn=e.target.closest('[data-page]');if(btn)setPage(btn.dataset.page)});
function safe(text){const div=document.createElement('div');div.textContent=text;return div.innerHTML}
function update(data){
  const settingsChanged = !state || JSON.stringify(state.config) !== JSON.stringify(data.config);
  state=data;
  const java = data.javaVersion || '—';
  $('#version').textContent = `Pumpkin ${data.version || '—'} · Java ${java}`;
  $('#java-label').textContent = `Java · ${java}`;
  $('#java-version').textContent = java;
  $('#java-protocol').textContent = `PROTOCOL ${data.protocol || '—'}`;
  $('#active-world').textContent=data.world;$('#map-world-name').textContent=data.world;$('#seed-value').textContent=data.seed;
  const capacity = document.createElement('small');
  capacity.textContent = data.maxPlayers ? ` / ${data.maxPlayers}` : '';
  $('#online-count').replaceChildren(String(data.online ?? '—'), capacity);
  const source = !data.running ? 'Server offline' : data.online === null ? 'Waiting for player telemetry' : 'Live player telemetry';
  $('#online-source').textContent = source;
  $('#player-names').textContent = data.online === null ? source : data.players.map(p => p.name).join(', ') || 'No players online';
  $('#status-title').textContent=data.running?'Server is running':'Server is offline';$('#status-description').textContent=data.running?`Your Pumpkin world is up. Connect with vanilla Java ${java} at localhost:25565.`:'Start your Pumpkin server when you’re ready to play.';$('#server-toggle').classList.toggle('running',data.running);$('#toggle-icon').textContent=data.running?'■':'▶';$('#toggle-label').textContent=data.running?'Stop server':'Start server';$('.status-symbol').classList.toggle('online',data.running);
  $('#quick-difficulty').textContent=data.config.difficulty;$('#quick-gamemode').textContent=data.config.gamemode;$('#quick-view').textContent=data.config.view_distance;
  if (settingsChanged) {
    $('#difficulty').value=data.config.difficulty;
    $('#gamemode').value=data.config.gamemode;
    $('#hardcore').checked=data.config.hardcore;
    $('#allow-nether').checked=data.config.allow_nether;
    $('#allow-end').checked=data.config.allow_end;
    $('#view-distance').value=data.config.view_distance;
    $('#view-label').textContent=data.config.view_distance;
    $('#simulation-distance').value=data.config.simulation_distance;
    $('#sim-label').textContent=data.config.simulation_distance;
  }
  $('#plugin-count').textContent=data.plugins.length;$('#plugins-list').innerHTML=data.plugins.length?data.plugins.map(p=>`<div class="plugin-row"><div class="plugin-file">▧</div><div><b>${safe(p)}</b><small>Local WASM plugin file</small></div></div>`).join(''):'<div class="plugin-empty">No .wasm plugins found in the server plugins folder.</div>';
  $('#console-state').textContent=data.running?'ONLINE':'OFFLINE';$('#console-dot').classList.toggle('online',data.running);$('#command-input').disabled=!data.running;$('#command-input').placeholder=data.running?'Type a server command…':'Start the server to run commands…';$('#command-form button').disabled=!data.running;
  const feed=data.logs.slice(-5).reverse();$('#activity-feed').innerHTML=feed.length?feed.map(line=>`<div class="term-line">${safe(line)}</div>`).join(''):'<div class="empty-activity"><span>◌</span><div><b>Nothing happening yet</b><small>Start the server to see live logs here.</small></div></div>';
  $('#console-output').innerHTML=data.logs.slice(-45).map(line=>`<div class="term-line">${safe(line)}</div>`).join('')||'<div class="term-welcome">Pumpkin console <span>—</span> server output appears here when running.</div>';
}
async function refresh(){try{update(await api('/api/status'))}catch(e){toast(e.message,true)}}
const terrainView = { x: 0, z: 0, zoom: 1, world: '', dimension: 'overworld', drag: null };
let terrainReload;
function loadTerrainMap() {
  const image = $('#terrain-map-image');
  image.style.transform = `scale(${terrainView.zoom})`;
  clearTimeout(terrainReload);
  terrainReload = setTimeout(() => {
    image.src = `/api/terrain-map.svg?dimension=${encodeURIComponent(terrainView.dimension)}&bx=${Math.floor(terrainView.x)}&bz=${Math.floor(terrainView.z)}&t=${Date.now()}`;
    updateTerrainPlayers(window.liveMapPlayers || [], terrainView.world);
  }, terrainView.drag ? 120 : 0);
}
function centerTerrain(x, z, dimension) {
  terrainView.x = x; terrainView.z = z; terrainView.dimension = dimension;
  loadTerrainMap();
}
function updateTerrainPlayers(players, world) {
  window.liveMapPlayers = players;
  const layer = $('#terrain-map-players');
  layer.replaceChildren();
  for (const p of players.filter(p => p.world === world && p.dimension?.replace(/^minecraft:/, '') === terrainView.dimension && [p.x, p.z].every(Number.isFinite))) {
    const marker = document.createElement('button');
    marker.className = 'terrain-player-marker';
    marker.title = `${p.name}: ${Math.floor(p.x)}, ${Math.floor(p.z)} — center map`;
    marker.textContent = p.name;
    marker.style.left = `${50 + (p.x - terrainView.x) * 0.2 * terrainView.zoom}%`;
    marker.style.top = `${50 + (p.z - terrainView.z) * 0.476 * terrainView.zoom}%`;
    marker.onclick = () => centerTerrain(p.x, p.z, terrainView.dimension);
    layer.append(marker);
  }
}
function updateMapPlayers(data, frame, link) {
  const list = $('#map-players');
  const players = data.players.filter(p => p.world === data.world && [p.x, p.y, p.z].every(Number.isFinite));
  const buttons = new Map([...list.querySelectorAll('button')].map(button => [button.dataset.player, button]));
  if (!players.length) {
    list.textContent = data.online === null ? 'Positions unavailable' : 'No players in this world';
    return;
  }
  if (!buttons.size) list.replaceChildren();
  for (const p of players) {
    const key = p.id || p.uuid || p.name;
    const button = buttons.get(key) || document.createElement('button');
    buttons.delete(key);
    const dimension = String(p.dimension).replace(/^minecraft:/, '');
    button.dataset.player = key;
    button.className = 'outline-button';
    button.textContent = `${p.name} · ${dimension} · ${[p.x, p.y, p.z].map(Math.floor).join(', ')}`;
    button.disabled = !data.url && !data.installed;
    button.title = button.disabled ? 'Waiting for terrain in this dimension' : 'Center map';
    button.onclick = () => {
      // BlueMap 5.31: map, XYZ, distance, rotation, angle, tilt, orthographic, view mode.
      if (data.url && data.dimensions.includes(dimension)) {
        const hash = `#${dimension}:${p.x}:${p.y}:${p.z}:80:0:0.8:0:0:perspective`;
        frame.contentWindow.location.hash = hash;
        link.href = data.url + hash;
      }
      centerTerrain(p.x, p.z, dimension);
    };
    if (!button.parentNode) list.append(button);
  }
  for (const button of buttons.values()) button.remove();
}
let mapRequestPending = false;
async function refreshMap() {
  if (mapRequestPending) return;
  mapRequestPending = true;
  const notice = $('#bluemap-notice');
  try {
    const data = await api('/api/bluemap');
    const frame = $('#bluemap-viewer');
    const link = $('#bluemap-open');
    $('#map-world-name').textContent = data.world;
    $('#bluemap-player-status').textContent = !data.running ? 'Server offline' :
      !data.installed ? 'Player bridge not installed' : data.online === null ? 'Waiting for player data' : data.online + ' online';
    $('#bluemap-render-status').textContent = data.rendering ? 'Updating terrain…' :
      data.renderedAt ? 'Rendered ' + new Date(data.renderedAt).toLocaleString() : '';
    notice.textContent = data.error || (!data.configured ? 'To enable rendering, review bluemap/core.conf and enable the Minecraft asset download.' :
      !data.url ? (data.rendering ? 'Rendering the first map…' : 'Preparing a saved world snapshot…') : '');
    notice.hidden = !notice.textContent;
    link.hidden = frame.hidden = !data.url;
    $('#terrain-map').hidden = Boolean(data.url);
    $('#terrain-map-message').hidden = Boolean(data.url);
    if (data.url) {
      if (frame.dataset.world !== data.world) link.href = data.url;
      if (frame.dataset.revision !== data.revision || frame.dataset.world !== data.world) {
        let camera = '';
        if (frame.dataset.world === data.world) camera = frame.contentWindow?.location.hash || '';
        frame.src = data.url + '?rev=' + encodeURIComponent(data.revision) + camera;
        frame.dataset.revision = data.revision;
        frame.dataset.world = data.world;
      }
    } else if (frame.hasAttribute('src')) {
      frame.removeAttribute('src');
      delete frame.dataset.revision;
      delete frame.dataset.world;
    }
    updateMapPlayers(data, frame, link);
    if (terrainView.world !== data.world) {
      terrainView.world = data.world; terrainView.x = 0; terrainView.z = 0;
      terrainView.dimension = 'overworld'; terrainView.zoom = 1;
      loadTerrainMap();
    }
    updateTerrainPlayers(data.players, data.world);
  } catch (error) {
    $('#map-players').textContent = 'Positions unavailable';
    notice.hidden = false;
    notice.textContent = error.message;
  } finally { mapRequestPending = false; }
}

$('#server-toggle').addEventListener('click',async()=>{try{await api(state?.running?'/api/server/stop':'/api/server/start',{method:'POST'});toast(state?.running?'Stopping server safely…':'Starting Pumpkin…');setTimeout(refresh,500)}catch(e){toast(e.message,true)}});
$('#view-distance').addEventListener('input',e=>$('#view-label').textContent=e.target.value);$('#simulation-distance').addEventListener('input',e=>$('#sim-label').textContent=e.target.value);
$('#save-settings').addEventListener('click',async()=>{try{await api('/api/settings',{method:'PUT',body:JSON.stringify({difficulty:$('#difficulty').value,gamemode:$('#gamemode').value,hardcore:$('#hardcore').checked,allow_nether:$('#allow-nether').checked,allow_end:$('#allow-end').checked,view_distance:+$('#view-distance').value,simulation_distance:+$('#simulation-distance').value})});toast('Settings saved. They apply on next startup.');await refresh()}catch(e){toast(e.message,true)}});
$('#create-world').addEventListener('click',async()=>{const name=$('#world-name').value.trim();if(!confirm(`Create “${name}” as a new world? Existing world folders will be preserved. The server must be stopped.`))return;try{const result=await api('/api/world',{method:'POST',body:JSON.stringify({name,seed:$('#world-seed').value.trim()})});$('#world-seed').value='';$('#world-name').value=`${name}-next`;toast(`World “${result.world}” configured · seed ${result.seed}`);await refresh()}catch(e){toast(e.message,true)}});
$$('.template').forEach(button=>button.addEventListener('click',()=>{selectedTemplate=button.dataset.template;$$('.template').forEach(b=>b.classList.toggle('active',b===button));updatePreview()}));
function updatePreview(){const t=templates[selectedTemplate];const message=$('#announcement').value.trim()||'A new adventure awaits...';const preview=$('#preview-message');preview.textContent=`${t.symbol} ${message}`;preview.className=`preview-text ${t.color}-text`}
$('#announcement').addEventListener('input',updatePreview);
$('#send-announcement').addEventListener('click',async()=>{const text=$('#announcement').value.trim();if(!text)return toast('Write a message first.',true);const t=templates[selectedTemplate];const command=`tellraw @a {"text":"${t.symbol} ${text.replaceAll('\\','\\\\').replaceAll('"','\\"')}","color":"${t.chatColor}"}`;try{await api('/api/command',{method:'POST',body:JSON.stringify({command})});toast('Announcement sent to everyone.')}catch(e){toast(e.message,true)}});
$('#command-form').addEventListener('submit',async e=>{e.preventDefault();const input=$('#command-input');if(!input.value.trim())return;try{await api('/api/command',{method:'POST',body:JSON.stringify({command:input.value})});input.value='';setTimeout(refresh,200)}catch(err){toast(err.message,true)}});
$('#terrain-zoom-in').addEventListener('click',()=>{terrainView.zoom=Math.min(5,terrainView.zoom*1.25);loadTerrainMap()});
$('#terrain-zoom-out').addEventListener('click',()=>{terrainView.zoom=Math.max(.5,terrainView.zoom/1.25);loadTerrainMap()});
$('#terrain-map').addEventListener('wheel',event=>{event.preventDefault();terrainView.zoom=Math.max(.5,Math.min(5,terrainView.zoom*(event.deltaY<0?1.15:1/1.15)));loadTerrainMap()},{passive:false});
$('#terrain-map').addEventListener('pointerdown',event=>{if(event.target.closest('.terrain-player-marker'))return;terrainView.drag={x:event.clientX,y:event.clientY,blockX:terrainView.x,blockZ:terrainView.z};event.currentTarget.setPointerCapture(event.pointerId)});
$('#terrain-map').addEventListener('pointermove',event=>{if(!terrainView.drag)return;const rect=event.currentTarget.getBoundingClientRect();terrainView.x=terrainView.drag.blockX-(event.clientX-terrainView.drag.x)/rect.width*500/terrainView.zoom;terrainView.z=terrainView.drag.blockZ-(event.clientY-terrainView.drag.y)/rect.height*210/terrainView.zoom;loadTerrainMap()});
$('#terrain-map').addEventListener('pointerup',()=>terrainView.drag=null);
setInterval(refresh,1800);
setInterval(() => { if ($('#page-map').classList.contains('active')) refreshMap(); }, 1500);
refresh();
const initialView=new URLSearchParams(location.search).get('view');if(initialView&&$(`#page-${initialView}`))setPage(initialView);
