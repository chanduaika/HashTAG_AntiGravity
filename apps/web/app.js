import { supabase, isConfigured } from './supabase.js';

const $ = (s, root=document) => root.querySelector(s);
const $$ = (s, root=document) => [...root.querySelectorAll(s)];
function showInitFailure(selector,label,retry,error){
  const root=$(selector);if(!root)return;
  root.replaceChildren();
  const panel=document.createElement('div');panel.className='empty-state';
  const title=document.createElement('strong');title.textContent=`${label} could not load`;
  const detail=document.createElement('p');detail.textContent=error?.message||'Check your connection, then retry.';
  const button=document.createElement('button');button.type='button';button.className='button button-outline';button.textContent='Retry';
  button.addEventListener('click',async()=>{button.disabled=true;button.textContent='Retrying…';try{await retry();}catch(nextError){showInitFailure(selector,label,retry,nextError);}});
  panel.append(title,detail,button);root.append(panel);
}
const money = n => '₹' + Number(n).toLocaleString('en-IN');
const escapeHTML = s => String(s ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
function weightUpperBound(value){const text=String(value||'');const match=text.match(/(\d+(?:\.\d+)?)\s*(?:–|—|-|to)\s*(\d+(?:\.\d+)?)\s*kg/i)||text.match(/(\d+(?:\.\d+)?)\s*kg/i);return match?Number(match[2]||match[1]):null}
function productWeightKg(product){const specs=product.specs||{};const source=[specs.weight,specs.body,...(product.features||[])].filter(Boolean).join(' ');const labeled=source.match(/(?:weight|body)\s*[·:—-]*\s*([^·]+)/i);return weightUpperBound(labeled?.[1]||specs.weight||'')}
function productBodyLabel(product){const specs=product.specs||{};return specs.body||product.features?.find(value=>/^body\s*[·:—-]/i.test(value))?.replace(/^body\s*[·:—-]\s*/i,'')||''}
function productWeightLabel(product){const specs=product.specs||{},value=specs.weight||productBodyLabel(product).match(/\d+(?:\.\d+)?\s*(?:–|—|-|to)\s*\d+(?:\.\d+)?\s*kg|\d+(?:\.\d+)?\s*kg/i)?.[0]||'';return value}
function productUpgradeKind(product){const specs=product.specs||{},text=[specs.upgrade_limit,product.ram,...(product.features||[])].filter(Boolean).join(' ').toLowerCase();if(/soldered|not user.upgradeable|non.upgradeable/.test(text))return 'soldered';if(/upgradeable|upgrade path|ram upgrade/.test(text))return 'upgradeable';return 'unknown'}
let activeCartScope='guest';
let resolveCartScopeReady;
const cartScopeReady=new Promise(resolve=>{resolveCartScopeReady=resolve;});
function cartStorageKey(){return `ht.cart.${activeCartScope}`}
function mergeGuestCartIntoUser(userScopeKey){
  try{
    const guestRaw=localStorage.getItem('ht.cart.guest')||localStorage.getItem('ht.cart');
    if(!guestRaw)return;
    const guestItems=JSON.parse(guestRaw);
    if(!Array.isArray(guestItems)||!guestItems.length){localStorage.removeItem('ht.cart.guest');localStorage.removeItem('ht.cart');return;}
    const userRaw=localStorage.getItem(userScopeKey);
    const userItems=userRaw?JSON.parse(userRaw):[];
    const merged=Array.isArray(userItems)?[...userItems]:[];
    for(const item of guestItems){
      if(!item||typeof item.id!=='string')continue;
      const qty=Math.max(1,Math.min(20,Math.floor(Number(item.qty)||1)));
      const existing=merged.find(row=>row.id===item.id);
      if(existing)existing.qty=Math.min(20,(Number(existing.qty)||0)+qty);
      else merged.push({id:item.id,qty});
    }
    localStorage.setItem(userScopeKey,JSON.stringify(merged));
    localStorage.removeItem('ht.cart.guest');
    localStorage.removeItem('ht.cart');
  }catch{}
}
function setCartUser(userId){
  activeCartScope=userId?`user.${String(userId).replace(/[^a-zA-Z0-9_-]/g,'')}`:'guest';
  if(userId)mergeGuestCartIntoUser(cartStorageKey());
  resolveCartScopeReady?.();
  updateBagCount();
  window.__syncCheckoutCart?.();
}
const read = (key, fallback=[]) => { try { if(key==='cart'){const scoped=localStorage.getItem(cartStorageKey());if(scoped!==null)return JSON.parse(scoped)??fallback;const legacy=localStorage.getItem('ht.cart');if(legacy!==null){localStorage.setItem('ht.cart.guest',legacy);localStorage.removeItem('ht.cart');return activeCartScope==='guest'?JSON.parse(legacy)??fallback:fallback;}return fallback;}return JSON.parse(localStorage.getItem('ht.'+key)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => localStorage.setItem(key==='cart'?cartStorageKey():'ht.'+key, JSON.stringify(value));
let GUIDE_PRODUCTS = [];
let PRODUCT_LIST = [];
const PRODUCT_IDS = new Set();
const LEGACY_CART_IDS = { basic:'guide-001', median:'guide-021', codeone:'guide-011', power:'guide-051', ultrapower:'guide-056', workline:'guide-021' };
let catalogReady = false;
function normalizeCart(){const stored=read('cart',[]),source=Array.isArray(stored)?stored:[],items=[];for(const item of source){if(!item||typeof item.id!=='string')continue;const provisionalGuideId=!catalogReady&&/^guide-\d{3}$/.test(item.id)?item.id:null;const id=PRODUCT_IDS.has(item.id)?item.id:LEGACY_CART_IDS[item.id]||provisionalGuideId||(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(item.id)?item.id:null);if(!id)continue;const quantity=Number(item.qty),qty=Number.isFinite(quantity)?Math.max(1,Math.min(20,Math.floor(quantity))):1;const existing=items.find(row=>row.id===id);existing?existing.qty=Math.min(20,existing.qty+qty):items.push({id,qty})}if(JSON.stringify(source)!==JSON.stringify(items))write('cart',items);return items}
function updateBagCount(){const count=$('#bag-count');if(count)count.textContent=normalizeCart().reduce((sum,item)=>sum+item.qty,0)}
function toast(text){const el=$('#toast');if(!el)return;el.textContent=text;el.classList.add('show');clearTimeout(window.__toastTimer);window.__toastTimer=setTimeout(()=>el.classList.remove('show'),2400)}
function device(accent='#b9f66a'){return `<div class="device" style="--device-accent:${accent}"><div class="device-glow"></div><div class="device-screen">#</div><div class="device-base"></div></div>`}
function mapStoreProduct(row){
  const specs=row.specifications||{}, memory=String(specs.memory||'—'),storage=String(specs.storage||'—'),display=String(specs.display||'—');
  const storageMatch=storage.match(/\d+\s*(?:TB|GB)/i),ramMatch=memory.match(/\d+/),screenMatch=display.match(/\d+(?:\.\d+)?/);
  const imageUrl=row.image_path?supabase.storage.from('hashtag-product-images').getPublicUrl(row.image_path).data.publicUrl:(row.category?`/laptops/${row.category}.jpg`:'');
  const basePrice=Number(row.price),discountPercent=Number(row.discount_percent||0),price=Math.round(basePrice*(1-discountPercent/100)),guideNumber=Number(String(row.catalog_key||'').match(/guide-(\d+)/)?.[1]||0);
  const product={id:row.catalog_key||row.id,catalogKey:row.catalog_key||null,name:row.name,title:row.title||row.name,use:row.use_case||row.category,badge:row.badge||'HASHTAG',basePrice,discountPercent,price,compareAtPrice:discountPercent>0?basePrice:null,categories:[row.category],accent:row.accent||'#b9f66a',imageUrl,imageAlt:row.image_alt||row.name,ram:memory,ramGb:Number(ramMatch?.[0]||0),storage,storageShort:storageMatch?.[0]||storage,storageGb:storageMatch?.[0]?(Number(storageMatch[0].match(/\d+/)[0])*(/TB/i.test(storageMatch[0])?1024:1)):0,screen:display,screenShort:screenMatch?`${screenMatch[0]}-inch`:display,screenInches:Number(screenMatch?.[0]||0),cpu:specs.processor||'—',gpu:specs.graphics||'Integrated graphics',graphicsType:specs.graphics_type||'integrated',blurb:specs.description||row.title||row.name,features:Array.isArray(row.features)?row.features:[],specs:{...specs,processor:specs.processor||'—',graphics:specs.graphics||'—',display,memory,storage,battery:specs.battery||'—',charging:specs.charging||'—',cooling:specs.cooling||'—',body:specs.body||'—',notes:[specs.ports,specs.upgrade_limit,specs.warranty,specs.weight].filter(Boolean).join(' · ')||'—'},isStoreProduct:true,guideNumber};product.weightKgMax=productWeightKg(product);product.upgradeKind=productUpgradeKind(product);return product;
}
async function loadStoreProducts(){
  if(!isConfigured)return [];
  const {data,error}=await supabase.from('store_products').select('*').eq('is_active',true).is('archived_at',null).order('created_at',{ascending:false});
  if(error){console.warn('HASHTAG store products unavailable',error.message);return [];}
  const dynamic=(data||[]).map(mapStoreProduct),byGuide=new Map(dynamic.filter(p=>p.catalogKey).map(p=>[p.catalogKey,p]));
  PRODUCT_LIST.splice(0,PRODUCT_LIST.length,...GUIDE_PRODUCTS.map(p=>byGuide.get(p.id)||p),...dynamic.filter(p=>!p.catalogKey));
  PRODUCT_IDS.clear();PRODUCT_LIST.forEach(product=>PRODUCT_IDS.add(product.id));
  window.__renderCatalog?.();initHome();
  if(document.body.dataset.page==='product')initProduct();
  const modelSelect=$('#repair-model');
  dynamic.forEach(product=>{if(modelSelect&&!Array.from(modelSelect.options).some(option=>option.value===product.name)){const option=document.createElement('option');option.value=product.name;option.textContent=product.name;modelSelect.insertBefore(option,modelSelect.lastElementChild);}});
  return dynamic;
}
window.__reloadStoreProducts=loadStoreProducts;
function productCard(p){const wished=read('wishlist',[]).includes(p.id),compared=read('compare',[]).includes(p.id);const label=p.guideNumber?`${escapeHTML(p.badge||'HASHTAG')} · ${String(p.guideNumber).padStart(3,'0')}`:'HASHTAG PRODUCT',savings=Math.max(0,Number(p.basePrice||p.price)-Number(p.price)),ramChip=p.ramGb>0?`${escapeHTML(p.ramGb)} GB RAM`:escapeHTML(p.ram||'RAM —');return `<article class="product-card"><div class="product-art"><a class="product-art-link" href="/product.html?id=${encodeURIComponent(p.id)}"><span class="product-tag">${label}</span>${p.imageUrl?`<img class="product-photo" src="${escapeHTML(p.imageUrl)}" alt="${escapeHTML(p.imageAlt||p.name)}" loading="lazy">`:device(p.accent)}</a><button class="product-wish ${wished?'active':''}" data-wish="${escapeHTML(p.id)}" aria-label="Toggle wishlist" aria-pressed="${wished}" type="button">${wished?'♥':'♡'}</button><button class="product-quick-btn" type="button" data-quick-view="${escapeHTML(p.id)}">Quick view</button></div><div class="product-copy"><div class="product-use">${escapeHTML(p.use)}</div><a href="/product.html?id=${encodeURIComponent(p.id)}"><h3>${escapeHTML(p.name)}</h3></a><p class="product-short">${escapeHTML(p.title)}</p><div class="product-specs"><span class="spec-chip">${ramChip}</span><span class="spec-chip">${escapeHTML(p.storageShort||'Storage —')}</span><span class="spec-chip">${escapeHTML(p.screenShort||'Display —')}</span><span class="spec-chip">${p.graphicsType==='dedicated'?'Dedicated GPU':'Integrated GPU'}</span></div><div class="product-price"><b>${money(p.price)}</b>${p.discountPercent>0?`<del>${money(p.basePrice)}</del><span>${Number(p.discountPercent)}% off · save ${money(savings)}</span>`:`<span>Pre-tax INR · Hyderabad & AP delivery</span>`}</div><div class="product-actions"><a class="button button-outline" href="/product.html?id=${encodeURIComponent(p.id)}">View details <span>↗</span></a><button class="button button-outline compare-toggle ${compared?'is-selected':''}" type="button" data-compare="${escapeHTML(p.id)}" aria-pressed="${compared}">${compared?'Added to compare':'Compare'}</button><button class="button button-primary" data-add="${escapeHTML(p.id)}">Add to bag <span>＋</span></button></div></div></article>`}
async function refreshHeaderAlerts(userId){
  const link=$('.header-alerts-link');
  if(!link)return;
  if(!userId||!isConfigured){link.hidden=true;return;}
  try{
    const {count,error}=await supabase.from('user_notifications').select('id',{count:'exact',head:true}).eq('user_id',userId).eq('is_read',false);
    if(error)return;
    const unread=Number(count||0);
    const badge=link.querySelector('[data-header-alert-count]');
    if(badge)badge.textContent=String(unread);
    link.hidden=unread<=0;
  }catch{}
}
window.__refreshHeaderAlerts=refreshHeaderAlerts;
function renderAuthNav(session){const actions=$('.header-actions');if(!actions||!actions.querySelector('.bag-link')||document.body.dataset.page==='admin')return;actions.querySelectorAll('[data-auth-nav-item],a.auth-signup,a[href="/signin.html"],a[href="/signup.html"],a[href="/account.html"]').forEach(el=>el.remove());const bag=actions.querySelector('.bag-link');const add=(el)=>actions.insertBefore(el,bag||null);if(session?.user){const alerts=document.createElement('a');alerts.className='header-alerts-link';alerts.href='/account.html#account-notifications';alerts.dataset.authNavItem='true';alerts.hidden=true;alerts.innerHTML='Alerts <span data-header-alert-count>0</span>';add(alerts);refreshHeaderAlerts(session.user.id);const account=document.createElement('a');account.className='icon-link';account.href='/account.html';account.dataset.authNavItem='true';account.textContent='Account ↗';add(account);const signout=document.createElement('button');signout.className='auth-shortcut auth-signout';signout.type='button';signout.dataset.authNavItem='true';signout.textContent='Sign out';signout.addEventListener('click',async()=>{signout.disabled=true;signout.textContent='Signing out…';const {error}=await supabase.auth.signOut({scope:'local'});if(error){signout.disabled=false;signout.textContent='Sign out';toast(error.message);return}window.location.assign('/signin.html?signedout=1')});add(signout)}else{const signin=document.createElement('a');signin.className='auth-shortcut';signin.href='/signin.html';signin.dataset.authNavItem='true';signin.textContent='Sign in';add(signin);const signup=document.createElement('a');signup.className='auth-shortcut';signup.href='/signup.html';signup.dataset.authNavItem='true';signup.textContent='Create account';add(signup)}}
function initHeader(){updateBagCount();if(!window.__hashtagCartStorageSync){window.__hashtagCartStorageSync=true;window.addEventListener('storage',event=>{if(event.key===cartStorageKey()||event.key==='ht.cart')updateBagCount()})}const menu=$('.menu-toggle');if(menu&&!menu.dataset.bound){menu.addEventListener('click',()=>$('.main-nav')?.classList.toggle('open'));menu.dataset.bound='true'}if(!window.__hashtagAuthHeader){window.__hashtagAuthHeader=true;if(isConfigured){supabase.auth.getSession().then(({data})=>{setCartUser(data.session?.user?.id||null);renderAuthNav(data.session)}).catch(()=>{setCartUser(null);renderAuthNav(null)});supabase.auth.onAuthStateChange((_event,session)=>{setCartUser(session?.user?.id||null);renderAuthNav(session)})}else{resolveCartScopeReady?.();renderAuthNav(null)}}if(window.__hashtagHeaderEvents)return;window.__hashtagHeaderEvents=true;document.addEventListener('click',async e=>{const add=e.target.closest('[data-add]');if(add){e.preventDefault();const cart=normalizeCart(),id=add.dataset.add,found=cart.find(x=>x.id===id);found?found.qty++:cart.push({id,qty:1});write('cart',cart);initHeader();toast('Added to your bag.');return}const wish=e.target.closest('[data-wish]');if(wish){e.preventDefault();const id=wish.dataset.wish,isDetailWish=Boolean(wish.closest('.detail-actions'));let list=read('wishlist',[]);const removing=list.includes(id);list=removing?list.filter(x=>x!==id):[...list,id];write('wishlist',list);wish.classList.toggle('active',!removing);wish.textContent=isDetailWish?(removing?'♡ Wishlist':'♥ Saved'):(removing?'♡':'♥');wish.setAttribute('aria-pressed',String(!removing));if(isConfigured){const {data:{user}}=await supabase.auth.getUser();if(user){const result=removing?await supabase.from('saved_laptops').delete().eq('user_id',user.id).eq('product_id',id):await supabase.from('saved_laptops').upsert({user_id:user.id,product_id:id},{onConflict:'user_id,product_id',ignoreDuplicates:true});if(result.error){const restored=removing?[...list,id]:list.filter(x=>x!==id);write('wishlist',restored);const isRestoredSaved=restored.includes(id);wish.classList.toggle('active',isRestoredSaved);wish.textContent=isDetailWish?(isRestoredSaved?'♥ Saved':'♡ Wishlist'):(isRestoredSaved?'♥':'♡');wish.setAttribute('aria-pressed',String(isRestoredSaved));toast('Could not sync your saved laptop. Please sign in again and retry.');return}}}toast(removing?'Removed from saved laptops.':'Saved to your laptops.')}})}
function initHome(){const target=$('#featured-products');if(target){const featured=[...PRODUCT_LIST.filter(p=>!p.guideNumber).slice(0,2),...['guide-001','guide-011','guide-021','guide-051'].map(id=>PRODUCT_LIST.find(p=>p.id===id)).filter(Boolean)].slice(0,4);target.innerHTML=featured.map(productCard).join('')}}
const USE_CASE_GUIDES={
  all:'Compare everyday, office, programming and gaming trade-offs side by side. Integrated graphics generally keep weight and price lower; dedicated GPUs improve 3D/gaming performance at higher weight and power draw.',
  student:'Student fit: prioritize 8GB–16GB RAM, practical 512GB SSD, and lighter weight for carrying to class. Check whether RAM is soldered or upgradeable before locking an 8GB configuration.',
  professional:'Work & office fit: integrated graphics, a clear anti-glare display, comfortable keyboard and reliable battery matter more than heavy discrete GPUs.',
  programming:'Programming fit: prioritize 16GB+ RAM, sustained CPU performance, cooling and ports for IDEs, local servers and containers; integrated graphics often keeps noise and price down.',
  gaming:'Gaming fit: dedicated graphics, thermal cooling, display refresh rate and power adapter matter most, trading off battery life and portability.',
  creator:'Creator fit: colour-accurate displays, 16GB+ RAM and fast SSDs help photo and layout work; heavier exports benefit from dedicated GPUs.',
  video:'Video & studio fit: dedicated GPUs, stronger cooling and 1TB+ SSDs handle timelines smoothly, with higher weight and charger requirements.',
  engineering:'Engineering & CAD fit: prioritize sustained multi-core CPU, 16GB–32GB+ RAM and dedicated graphics for 3D assemblies.',
  travel:'Travel fit: look for up to 14-inch screens, lighter chassis weight and integrated graphics; published battery figures remain reference targets until hardware testing.',
  ai:'Local AI fit: large memory (32GB+) and dedicated VRAM accelerate local models, with higher cost and chassis weight.',
  convertible:'2-in-1 fit: touchscreen/pen flexibility adds convenience for notes and sketches; check RAM upgrade limits carefully on thin convertibles.'
};
function syncCompareUI(){
  const ids=read('compare',[]);
  $$('[data-compare]').forEach(button=>{
    const selected=ids.includes(button.dataset.compare);
    button.classList.toggle('is-selected',selected);
    button.setAttribute('aria-pressed',String(selected));
    button.textContent=selected?'Added to compare':'Compare';
  });
  const shortcut=$('#product-compare-shortcut');
  if(shortcut){
    shortcut.hidden=ids.length===0;
    shortcut.textContent=`Compare shortlist (${ids.length}) ↗`;
  }
  const page=document.body.dataset.page||'';
  if(['home','catalog','product'].includes(page)){
    let dock=$('#compare-dock');
    if(!dock){
      dock=document.createElement('aside');
      dock.id='compare-dock';
      dock.className='compare-dock';
      dock.setAttribute('aria-label','Comparison shortlist');
      dock.hidden=true;
      dock.innerHTML='<span class="compare-dock-count"></span><span class="compare-dock-names"></span><a class="button button-primary" id="compare-dock-go" href="/catalog.html#compare-panel">Compare now ↗</a><button class="button button-outline" id="compare-dock-clear" type="button">Clear</button>';
      document.body.append(dock);
      dock.querySelector('#compare-dock-clear').addEventListener('click',()=>{write('compare',[]);syncCompareUI();window.__renderCatalog?.();});
      dock.querySelector('#compare-dock-go').addEventListener('click',event=>{
        if(document.body.dataset.page==='catalog'&&$('#compare-panel')){
          event.preventDefault();
          $('#compare-panel').scrollIntoView({behavior:'smooth',block:'start'});
        }
      });
    }
    const items=ids.map(id=>PRODUCT_LIST.find(p=>p.id===id)).filter(Boolean);
    dock.hidden=items.length===0;
    dock.querySelector('.compare-dock-count').textContent=`Compare ${items.length}/3`;
    dock.querySelector('.compare-dock-names').textContent=items.map(p=>p.name).join(' · ');
  }
}
function initCatalog(){
  const params=new URLSearchParams(location.search),cat=params.get('category')||'all';
  const names={all:['Explore all','HASHTAG laptops.','Browse all 100 HASHTAG configurations tailored for study, work, programming, creation, gaming, engineering and local AI — with verified stock in Hyderabad & Andhra Pradesh.'],student:['For students,','start curious.','Everyday hashTAG configurations for study and daily use. Check memory upgrade options carefully before locking an 8GB or 16GB configuration.'],professional:['For work,','make space.','Business-focused hashTAG configurations built for office workflows, video calls, security and travel.'],programming:['For developers,','build more.','Programming hashTAG laptops for IDEs, containers, local servers and sustained multitasking.'],creator:['For creators,','see in colour.','Photo and design hashTAG laptops with colour-accurate displays and fast memory.'],video:['For studios,','render more.','Video and motion-graphics hashTAG systems with dedicated graphics and stronger cooling.'],gaming:['For gaming,','turn it up.','High-refresh hashTAG gaming laptops with dedicated GPUs and thermal headroom.'],engineering:['For engineering,','build in 3D.','CAD, 3D and engineering-oriented hashTAG workstation configurations.'],travel:['For travel,','carry less.','Lightweight hashTAG Ultrabooks with efficient displays for all-day portability.'],ai:['For local AI,','think bigger.','AI and machine-learning hashTAG laptops with high memory bandwidth, storage and dedicated GPUs.'],convertible:['For touch,','stay flexible.','Touchscreen and pen-ready 2-in-1 hashTAG laptops for notes, sketching and presentations.']};
  const title=$('#catalog-title'),desc=$('#catalog-description'),count=$('#product-count'),grid=$('#catalog-products');
  const data=names[cat]||names.all;
  if(title)title.innerHTML=`${data[0]} <em>${data[1]}</em>`;
  if(desc)desc.textContent=data[2];
  const comparePanel=$('#compare-panel'),compareResults=$('#compare-results');
  const renderCompare=()=>{
    if(!comparePanel||!compareResults)return;
    const selected=read('compare',[]).map(id=>PRODUCT_LIST.find(product=>product.id===id)).filter(Boolean);
    comparePanel.hidden=selected.length===0;
    if(!selected.length){compareResults.innerHTML='';syncCompareUI();return;}
    const rows=[
      ['Listing status',p=>p.guideNumber?`HASHTAG Series ${String(p.guideNumber).padStart(3,'0')} (Hyderabad & AP inventory)`:'HASHTAG Store SKU (stock confirmed before order)'],
      ['Use & fit',p=>p.use],
      ['Price (excl. tax)',p=>`${money(p.price)}${p.discountPercent>0?` (${Number(p.discountPercent)}% off ${money(p.basePrice)})`:''} · pre-tax INR`],
      ['Processor',p=>p.cpu],
      ['Graphics',p=>p.gpu],
      ['RAM',p=>p.ram],
      ['SSD',p=>p.storage],
      ['Screen',p=>p.screen],
      ['Upgradeability',p=>p.specs.upgrade_limit||(p.upgradeKind==='upgradeable'?'Documented upgrade path':p.upgradeKind==='soldered'?'Soldered memory':'Confirm before purchase')],
      ['Weight',p=>p.specs.weight||'Not specified'],
      ['Battery & charging',p=>[p.specs.battery,p.specs.charging].filter(v=>v&&v!=='—').join(' · ')||'Not specified'],
      ['Warranty',p=>p.specs.warranty||'1-year battery plan · confirm model terms'],
      ['Trade-offs & notes',p=>p.features.length?p.features.join(' · '):(p.blurb||'—')]
    ];
    compareResults.innerHTML=`<table class="compare-table"><thead><tr><th>Specification</th>${selected.map(p=>`<th><div class="compare-col-head"><div><a href="/product.html?id=${encodeURIComponent(p.id)}">${escapeHTML(p.name)}</a><small>${escapeHTML(p.title)}</small></div><button class="remove-item" type="button" data-remove-compare="${escapeHTML(p.id)}">Remove</button></div></th>`).join('')}</tr></thead><tbody>${rows.map(([label,getValue])=>`<tr><th>${escapeHTML(label)}</th>${selected.map(p=>`<td>${escapeHTML(getValue(p))}</td>`).join('')}</tr>`).join('')}</tbody></table><p class="summary-note">Specs, upgrade paths, 1-year limited warranty, Hyderabad/AP stock and final pre-tax pricing are confirmed by HASHTAG before order acceptance.</p>`;
    syncCompareUI();
  };
  const pagination=$('#catalog-pagination');let catalogPage=1;const pageSize=20;
  const render=()=>{
    const categoryProducts=cat==='all'?PRODUCT_LIST:PRODUCT_LIST.filter(p=>p.categories.includes(cat));
    const query=($('#catalog-search')?.value||'').trim().toLowerCase();
    const minRam=Number($('#catalog-ram')?.value||0),graphics=$('#catalog-graphics')?.value||'any',storageMin=Number($('#catalog-storage')?.value||0),screenSize=$('#catalog-screen-size')?.value||'any',maxWeight=Number($('#catalog-weight')?.value||0),upgrade=$('#catalog-upgrade')?.value||'any';
    const priceRange=$('#catalog-price-range')?.value||'any',sort=$('#catalog-sort')?.value||'recommended';
    const list=categoryProducts.filter(p=>{
      const text=[p.name,p.title,p.use,p.ram,p.storage,p.cpu,p.gpu,...Object.values(p.specs)].join(' ').toLowerCase();
      let inPriceRange=true;
      if(priceRange!=='any'){
        const [min,max]=priceRange.split('-').map(Number);
        inPriceRange=p.price>=min&&(Number.isNaN(max)||p.price<max);
      }
      const fitsScreen=screenSize==='any'||(screenSize==='up-to-14'?p.screenInches<=14:screenSize==='14.1-15.9'?p.screenInches>14&&p.screenInches<16:p.screenInches>=16);
      const fitsUpgrade=upgrade==='any'||p.upgradeKind===upgrade;
      return (!query||text.includes(query))&&(!minRam||p.ramGb>=minRam)&&(graphics==='any'||p.graphicsType===graphics)&&(!storageMin||p.storageGb>=storageMin)&&fitsScreen&&(!maxWeight||(p.weightKgMax!==null&&p.weightKgMax<=maxWeight))&&fitsUpgrade&&inPriceRange;
    }).sort((a,b)=>sort==='price-asc'?a.price-b.price:sort==='price-desc'?b.price-a.price:0);
    const totalPages=Math.max(1,Math.ceil(list.length/pageSize));catalogPage=Math.min(catalogPage,totalPages);
    if(count){count.textContent=`${list.length} HASHTAG model${list.length===1?'':'s'} · showing ${list.length?((catalogPage-1)*pageSize+1):0}–${Math.min(catalogPage*pageSize,list.length)}`;}
    if(grid)grid.innerHTML=list.length?list.slice((catalogPage-1)*pageSize,catalogPage*pageSize).map(productCard).join(''):'<div class="empty-state">No laptops match those filters. Try clearing one or two.</div>';
    if(pagination)pagination.innerHTML=totalPages>1?`<button class="button button-outline" type="button" data-catalog-page="${catalogPage-1}" ${catalogPage===1?'disabled':''}>← Previous</button><span>Page ${catalogPage} of ${totalPages}</span><button class="button button-outline" type="button" data-catalog-page="${catalogPage+1}" ${catalogPage===totalPages?'disabled':''}>Next →</button>`:'';
    renderCompare();
  };
  window.__renderCatalog=render;
  render();
  pagination?.addEventListener('click',event=>{const button=event.target.closest('[data-catalog-page]');if(!button||button.disabled)return;catalogPage=Number(button.dataset.catalogPage);render();$('#catalog-products')?.scrollIntoView({behavior:'smooth',block:'start'});});
  $$('#category-tabs a').forEach(a=>a.classList.toggle('active',a.dataset.category===cat));
  $$('.main-nav a[data-category]').forEach(a=>a.classList.toggle('active',a.dataset.category===cat));
  ['catalog-search','catalog-ram','catalog-graphics','catalog-storage','catalog-screen-size','catalog-weight','catalog-upgrade','catalog-price-range','catalog-sort'].forEach(id=>$('#'+id)?.addEventListener(id==='catalog-search'?'input':'change',()=>{catalogPage=1;render()}));
  $('#clear-catalog-filters')?.addEventListener('click',()=>{if($('#catalog-search'))$('#catalog-search').value='';['catalog-ram','catalog-graphics','catalog-storage','catalog-screen-size','catalog-weight','catalog-upgrade','catalog-price-range'].forEach(id=>{if($('#'+id))$('#'+id).value='any'});if($('#catalog-sort'))$('#catalog-sort').value='recommended';catalogPage=1;render();});
  $('#clear-compare')?.addEventListener('click',()=>{write('compare',[]);render();});
  compareResults?.addEventListener('click',event=>{const remove=event.target.closest('[data-remove-compare]');if(!remove)return;write('compare',read('compare',[]).filter(id=>id!==remove.dataset.removeCompare));render();});
  $('#laptop-finder')?.addEventListener('submit',event=>{
    event.preventDefault();
    const values=new FormData(event.currentTarget),use=String(values.get('use')),screen=String(values.get('screen')),budget=String(values.get('budget'));
    let matches=cat==='all'?PRODUCT_LIST:PRODUCT_LIST.filter(p=>p.categories.includes(cat));
    if(use!=='all')matches=matches.filter(p=>p.categories.includes(use));
    if(screen==='14')matches=matches.filter(p=>p.screenInches>0&&p.screenInches<=14.2);
    else if(screen==='15.6')matches=matches.filter(p=>p.screenInches>14.2&&p.screenInches<16);
    else if(screen==='16')matches=matches.filter(p=>p.screenInches>=16);
    if(budget!=='any')matches=matches.filter(p=>p.price<=Number(budget));
    const result=$('#finder-results'),totalMatches=matches.length,visibleMatches=matches.slice(0,8),guideText=USE_CASE_GUIDES[use]||USE_CASE_GUIDES.all;
    if(!result)return;
    result.hidden=false;
    result.innerHTML=`<div class="finder-result-heading"><div class="dashboard-top"><h3>${totalMatches?`${totalMatches} match${totalMatches===1?'':'es'} found`:'No exact match yet'}</h3><button class="button button-outline" type="button" id="clear-finder-results">Hide guide results</button></div><p class="finder-tradeoff-note">${escapeHTML(guideText)}</p><p class="summary-note">Showing up to 8 matches. Stock across Hyderabad &amp; Andhra Pradesh is confirmed by HASHTAG before order acceptance.</p></div>${totalMatches?`<div class="product-grid product-grid-catalog">${visibleMatches.map(productCard).join('')}</div>`:'<p class="summary-note">Try a different screen size or a wider budget, or browse all combinations below.</p>'}`;
    $('#clear-finder-results')?.addEventListener('click',()=>{result.hidden=true;result.innerHTML='';});
  });
}
function initProduct(){const id=new URLSearchParams(location.search).get('id')||'guide-001',p=PRODUCT_LIST.find(x=>x.id===id)||PRODUCT_LIST[0],target=$('#product-detail');if(!target||!p)return;$('#product-breadcrumb')?.replaceChildren(document.createTextNode(p.name));document.title=`${p.name} — HASHTAG`;const compared=read('compare',[]).includes(p.id),compareCount=read('compare',[]).length;const rows=[['Processor / chip',p.specs.processor],['Graphics',p.specs.graphics],['Display',p.specs.display],['Memory',p.specs.memory],['Storage',p.specs.storage],['Battery',p.specs.battery],['Charging',p.specs.charging],['Cooling',p.specs.cooling],['Body / design',p.specs.body],['Ports / connectivity',p.specs.ports||p.specs.notes],['Weight',p.specs.weight],['Warranty',p.specs.warranty],['Upgrade limit',p.specs.upgrade_limit],['Other features',p.features.join(' · ')]];const shownRows=rows.filter(([,value])=>String(value||'').trim()&&value!=='—'),savings=Math.max(0,Number(p.basePrice||p.price)-Number(p.price));target.innerHTML=`<div class="product-stage">${p.imageUrl?`<img class="product-photo product-photo-detail" src="${escapeHTML(p.imageUrl)}" alt="${escapeHTML(p.imageAlt||p.name)}">`:`${p.guideNumber?`<span class="stage-model">HASHTAG SERIES ${String(p.guideNumber).padStart(3,'0')}</span>`:''}${device(p.accent)}`}<span class="stage-caption">HASHTAG · ${p.guideNumber?`SERIES ${String(p.guideNumber).padStart(3,'0')}`:'STORE MODEL'}</span></div><div class="product-detail-copy"><p class="eyebrow">${escapeHTML(p.use)} · HASHTAG lineup</p><h1>${escapeHTML(p.name)}<br><em>${escapeHTML(p.title)}</em></h1><p class="detail-subtitle">${escapeHTML(p.blurb)}</p><div class="detail-price">${money(p.price)}${p.discountPercent>0?` <del>${money(p.basePrice)}</del>`:''}</div><div class="tax-caption">${p.discountPercent>0?`${Number(p.discountPercent)}% discount · You save ${money(savings)} · `:''}Pre-tax INR · Hyderabad &amp; AP delivery · tax extra</div><div class="detail-config"><label>Configuration</label><div>${escapeHTML(p.ram)} · ${escapeHTML(p.storage)}</div></div><h2 class="product-spec-heading">Full specification</h2><dl class="product-techspecs">${shownRows.map(([label,value])=>`<div><dt>${escapeHTML(label)}</dt><dd>${escapeHTML(value)}</dd></div>`).join('')}</dl><div class="detail-actions"><button class="button button-primary" data-add="${escapeHTML(p.id)}">Add to bag <span>＋</span></button><button class="button button-outline" data-wish="${escapeHTML(p.id)}" aria-pressed="${read('wishlist',[]).includes(p.id)}">${read('wishlist',[]).includes(p.id)?'♥ Saved':'♡ Wishlist'}</button><button class="button button-outline compare-toggle ${compared?'is-selected':''}" type="button" data-compare="${escapeHTML(p.id)}" aria-pressed="${compared}">${compared?'Added to compare':'Compare'}</button></div><div class="detail-compare-link-row"><a id="product-compare-shortcut" class="text-link" href="/catalog.html#compare-panel" ${compareCount?'':'hidden'}>Compare shortlist (${compareCount}) ↗</a></div><div class="notice"><strong>Ownership &amp; warranty</strong><p>${escapeHTML(p.specs.upgrade_limit|| (p.upgradeKind==='upgradeable'?'Memory/storage upgrade support listed for this configuration.':p.upgradeKind==='soldered'?'Memory is listed as soldered; choose enough RAM upfront.':'Upgrade limits can be confirmed with our Hyderabad team before purchase.'))} ${escapeHTML(p.specs.warranty||'Backed by HASHTAG 1-year limited warranty for verified internal battery or motherboard faults.')}</p></div><p class="detail-disclaimer">Specifications, Hyderabad &amp; Andhra Pradesh stock (100 units per hub at launch) and delivery charges are confirmed by HASHTAG before order acceptance. Prices exclude applicable taxes.</p></div>`}
function initCompareActions(){document.addEventListener('click',event=>{const button=event.target.closest('[data-compare]');if(!button)return;event.preventDefault();let ids=read('compare',[]);const removing=ids.includes(button.dataset.compare);if(removing)ids=ids.filter(id=>id!==button.dataset.compare);else if(ids.length>=3){toast('Compare up to three laptops at a time.');return;}else ids.push(button.dataset.compare);write('compare',ids);syncCompareUI();window.__renderCatalog?.();toast(removing?'Removed from comparison shortlist.':'Added to comparison shortlist.');});}
function initPinCoverageChecker(){
  const host=$('#pin-coverage-widget');
  if(!host)return;
  const savedPin=(()=>{try{const v=localStorage.getItem('ht.checkedPin')||'';return /^\d{6}$/.test(v)?v:'';}catch{return '';}})();
  host.innerHTML=`<div class="pin-checker-copy"><p class="eyebrow">DELIVERY COVERAGE CHECK</p><h2>Check your delivery <em>PIN code</em> before checkout.</h2><p class="summary-note">Active across Telangana &amp; Andhra Pradesh delivery hubs (Hyderabad &amp; Visakhapatnam). Area coverage confirms PIN serviceability; HASHTAG confirms stock, delivery charge and final quote.</p></div><form id="precheckout-pin-form" class="pin-checker-form" novalidate><div class="field"><label for="precheckout-pin">6-digit PIN code</label><input id="precheckout-pin" name="postal_code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="e.g. 500001" value="${escapeHTML(savedPin)}" required></div><button class="button button-primary" type="submit">Check delivery PIN ↗</button><p id="precheckout-pin-result" class="form-message" role="status"></p></form>`;
  const form=$('#precheckout-pin-form',host),input=$('#precheckout-pin',host),result=$('#precheckout-pin-result',host);
  form?.addEventListener('submit',async event=>{
    event.preventDefault();
    const pin=String(input?.value||'').trim();
    if(!/^\d{6}$/.test(pin)){
      result.textContent='Enter a valid 6-digit PIN code.';
      result.className='form-message is-error';
      return;
    }
    try{localStorage.setItem('ht.checkedPin',pin);}catch{}
    if(!isConfigured){
      result.textContent='PIN format is valid. Connect the HASHTAG backend to check active PIN coverage; the team confirms coverage manually before accepting orders.';
      result.className='form-message';
      return;
    }
    const button=form.querySelector('[type="submit"]');
    button.disabled=true;button.textContent='Checking…';
    try{
      const {data,error}=await supabase.from('delivery_pin_coverage').select('postal_code,city,state,estimated_days_min,estimated_days_max').eq('delivery_enabled',true).eq('postal_code',pin).maybeSingle();
      if(error)throw error;
      if(!data){
        result.textContent=`PIN ${pin} is not in the active Telangana / Andhra Pradesh delivery list yet. HASHTAG confirms coverage manually before accepting any order.`;
        result.className='form-message is-error';
      }else{
        const eta=data.estimated_days_min?` Estimated delivery: ${data.estimated_days_min}${data.estimated_days_max&&data.estimated_days_max!==data.estimated_days_min?`–${data.estimated_days_max}`:''} days.`:'';
        result.textContent=`Serviceable area: ${data.city}, ${data.state} (${data.postal_code}).${eta} Stock, delivery charge and final quote are still confirmed by the HASHTAG team.`;
        result.className='form-message is-success';
      }
    }catch(err){
      const offline=(typeof navigator!=='undefined'&&!navigator.onLine)||/failed to fetch|network/i.test(err?.message||'');
      result.textContent=offline?'You appear to be offline or unable to reach HASHTAG right now. Reconnect and retry; coverage is also confirmed at checkout.':`Could not check PIN right now: ${err?.message||'Check your connection and retry.'} Coverage will be confirmed at checkout.`;
      result.className='form-message is-error';
    }finally{
      button.disabled=false;button.textContent='Check delivery PIN ↗';
    }
  });
}
async function getCart(){await cartScopeReady;const items=normalizeCart(),missing=items.filter(item=>!PRODUCT_LIST.some(product=>product.id===item.id)).map(item=>item.id);if(missing.length&&isConfigured){const {data,error}=await supabase.from('store_products').select('*').in('id',missing);if(error)throw error;(data||[]).map(mapStoreProduct).forEach(product=>{if(!PRODUCT_LIST.some(row=>row.id===product.id)){PRODUCT_LIST.push(product);PRODUCT_IDS.add(product.id)}})}return items.map(item=>({...item,product:PRODUCT_LIST.find(product=>product.id===item.id)||null}))}
function initQuickView(){
  if(window.__hashtagQuickViewBound)return;
  window.__hashtagQuickViewBound=true;
  let dialog=null;
  const ensureDialog=()=>{
    if(dialog)return dialog;
    dialog=document.createElement('dialog');
    dialog.id='quick-view-modal';
    dialog.className='quick-view-modal';
    dialog.setAttribute('aria-label','Laptop quick view');
    dialog.addEventListener('click',event=>{if(event.target===dialog)dialog.close();});
    document.body.append(dialog);
    return dialog;
  };
  document.addEventListener('click',event=>{
    const trigger=event.target.closest('[data-quick-view]');
    if(!trigger)return;
    event.preventDefault();
    const product=PRODUCT_LIST.find(item=>item.id===trigger.dataset.quickView);
    if(!product)return;
    const modal=ensureDialog();
    const compared=read('compare',[]).includes(product.id);
    modal.innerHTML=`<div class="quick-view-body"><div class="quick-view-head"><div><p class="eyebrow">${escapeHTML(product.use)} · HASHTAG lineup</p><h2>${escapeHTML(product.name)}</h2><p class="summary-note">${escapeHTML(product.title)}</p></div><button class="button button-outline" type="button" id="quick-view-close">Close ×</button></div><div class="detail-price">${money(product.price)}${product.discountPercent>0?` <del>${money(product.basePrice)}</del>`:''} <span class="tax-caption">· Pre-tax INR · tax extra</span></div><div class="quick-view-specs"><div class="quick-view-spec"><span>Processor</span><strong>${escapeHTML(product.cpu)}</strong></div><div class="quick-view-spec"><span>Graphics</span><strong>${escapeHTML(product.gpu)}</strong></div><div class="quick-view-spec"><span>Memory</span><strong>${escapeHTML(product.ram)}</strong></div><div class="quick-view-spec"><span>Storage</span><strong>${escapeHTML(product.storage)}</strong></div><div class="quick-view-spec"><span>Display</span><strong>${escapeHTML(product.screen)}</strong></div><div class="quick-view-spec"><span>Upgradeability</span><strong>${escapeHTML(product.specs.upgrade_limit||(product.upgradeKind==='upgradeable'?'Upgrade path documented':product.upgradeKind==='soldered'?'Soldered RAM':'Confirm before purchase'))}</strong></div></div><p class="summary-note">${escapeHTML(product.specs.warranty||'1-year limited warranty for verified internal battery or motherboard faults.')}</p><div class="button-row"><button class="button button-primary" type="button" data-add="${escapeHTML(product.id)}">Add to bag ＋</button><button class="button button-outline compare-toggle ${compared?'is-selected':''}" type="button" data-compare="${escapeHTML(product.id)}" aria-pressed="${compared}">${compared?'Added to compare':'Compare'}</button><a class="button button-outline" href="/product.html?id=${encodeURIComponent(product.id)}">Full specs page ↗</a></div></div>`;
    modal.querySelector('#quick-view-close').addEventListener('click',()=>modal.close());
    modal.showModal();
  });
}
function initMotionEnhancements(){
  const header=$('.site-header');
  if(header&&!window.__hashtagScrollHeader){
    window.__hashtagScrollHeader=true;
    const sync=()=>header.classList.toggle('is-scrolled',window.scrollY>12);
    sync();
    window.addEventListener('scroll',sync,{passive:true});
  }
  const targets=$$('.category-card,.support-card,.service-inner,.manifesto-inner,.closing');
  if(!targets.length)return;
  if(!('IntersectionObserver'in window)){targets.forEach(el=>el.classList.add('is-visible'));return;}
  const observer=new IntersectionObserver(entries=>{
    for(const entry of entries){
      if(entry.isIntersecting){entry.target.classList.add('is-visible');observer.unobserve(entry.target);}
    }
  },{threshold:0.08});
  targets.forEach(el=>{
    const rect=el.getBoundingClientRect();
    if(rect.top<window.innerHeight*1.05){el.classList.add('is-visible');}
    else{el.classList.add('reveal-target');observer.observe(el);}
  });
}
document.addEventListener('DOMContentLoaded',async()=>{
  initHeader();initCompareActions();initQuickView();initMotionEnhancements();
  const page=document.body.dataset.page||'';
  if(['home','catalog','product','checkout','account','repair','support','signin','signup','technician','technician-signin','technician-signup','admin'].includes(page))initAppInstallPrompt();
  if(['home','catalog','product','checkout','account','repair'].includes(page)){
    const {PRODUCTS}=await import('./products.js');
    GUIDE_PRODUCTS=PRODUCTS.map(product=>({...product,specs:{...product.specs,body:productBodyLabel(product)||product.specs?.body||'',weight:productWeightLabel(product)||product.specs?.weight||''},basePrice:Number(product.basePrice||product.price),discountPercent:Number(product.discountPercent||0),compareAtPrice:product.discountPercent>0?Number(product.basePrice||product.price):null,price:Number(product.price),imageUrl:product.imageUrl||(product.categories?.[0]?`/laptops/${product.categories[0]}.jpg`:''),imageAlt:product.imageAlt||product.name,isStoreProduct:true,weightKgMax:productWeightKg(product),upgradeKind:productUpgradeKind(product)}));
    PRODUCT_LIST.splice(0,PRODUCT_LIST.length,...GUIDE_PRODUCTS);PRODUCT_IDS.clear();PRODUCT_LIST.forEach(product=>PRODUCT_IDS.add(product.id));catalogReady=true;
    initHome();initCatalog();initProduct();initPinCoverageChecker();syncCompareUI();
    if(['checkout','account'].includes(page)){
      const {initCheckoutLive,initAccountLive}=await import('./commerce.js');
      if(page==='checkout')initCheckoutLive({getCart,getCartItems:normalizeCart,getCartStorageKey:cartStorageKey,write,initHeader}).catch(error=>showInitFailure('#checkout-content','Checkout',()=>initCheckoutLive({getCart,getCartItems:normalizeCart,getCartStorageKey:cartStorageKey,write,initHeader}),error));
      if(page==='account')initAccountLive(PRODUCT_LIST).catch(error=>showInitFailure('#account-content','Your account',()=>initAccountLive(PRODUCT_LIST),error));
    }
    if(['repair','account'].includes(page)){
      const {initRepair}=await import('./repair.js');initRepair(PRODUCT_LIST).catch(error=>showInitFailure('#repair-app','Repair service',()=>initRepair(PRODUCT_LIST),error));
    }
    // Start product/catalog requests after first paint; example items remain visible as placeholders.
    loadStoreProducts();
  }
  if(['technician','technician-signin'].includes(page)){
    const {initTechnician}=await import('./repair.js');
    const selector=page==='technician'?'#technician-app':'#technician-signin-app';
    initTechnician().catch(error=>showInitFailure(selector,'Technician workspace',()=>initTechnician(),error));
  }
  if(page==='technician-signup'){
    const {initTechnicianSignup}=await import('./technician-signup.js');initTechnicianSignup();
  }
  if(page==='admin'){
    const {initAdminDashboard}=await import('./admin.js');initAdminDashboard().catch(error=>showInitFailure('#admin-content','Admin dashboard',()=>initAdminDashboard(),error));
  }
  if('serviceWorker'in navigator&&location.protocol.startsWith('http'))navigator.serviceWorker.register('/service-worker.js').catch(()=>{});
});

function initAppInstallPrompt(){
  let installPrompt=null;
  let banner=null;
  const removeBanner=()=>{banner?.remove();banner=null;};
  const mountBanner=()=>{
    if(banner||!installPrompt||sessionStorage.getItem('hashtag.install.dismissed'))return;
    banner=document.createElement('aside');
    banner.className='app-install-banner';
    banner.setAttribute('aria-label','Install HASHTAG app');
    banner.innerHTML='<div class="app-install-copy"><strong>Get HASHTAG on your home screen</strong><span>Quick access to your HASHTAG workspace.</span></div><button class="button button-primary app-install-action" type="button">Install app</button><button class="app-install-dismiss" type="button" aria-label="Dismiss install offer">×</button>';
    document.body.append(banner);
    banner.querySelector('.app-install-action').addEventListener('click',async()=>{
      const prompt=installPrompt;
      if(!prompt)return;
      installPrompt=null;
      try{await prompt.prompt();await prompt.userChoice;}catch(error){console.info('HASHTAG install prompt was not completed.',error);}
      removeBanner();
    });
    banner.querySelector('.app-install-dismiss').addEventListener('click',()=>{
      sessionStorage.setItem('hashtag.install.dismissed','1');
      removeBanner();
    });
  };
  window.addEventListener('beforeinstallprompt',event=>{
    event.preventDefault();
    installPrompt=event;
    mountBanner();
  });
  window.addEventListener('appinstalled',()=>{
    installPrompt=null;
    removeBanner();
  });
}
