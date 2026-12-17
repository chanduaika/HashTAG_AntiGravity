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
function cartStorageKey(){return `ht.cart.${activeCartScope}`}
function setCartUser(userId){activeCartScope=userId?`user.${String(userId).replace(/[^a-zA-Z0-9_-]/g,'')}`:'guest';updateBagCount();window.__syncCheckoutCart?.()}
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
  const imageUrl=row.image_path?supabase.storage.from('hashtag-product-images').getPublicUrl(row.image_path).data.publicUrl:'';
  const basePrice=Number(row.price),discountPercent=Number(row.discount_percent||0),price=Math.round(basePrice*(1-discountPercent/100)),guideNumber=Number(String(row.catalog_key||'').match(/guide-(\d+)/)?.[1]||0);
  const product={id:row.catalog_key||row.id,catalogKey:row.catalog_key||null,name:row.name,title:row.title||row.name,use:row.use_case||row.category,badge:row.badge||'HASHTAG',basePrice,discountPercent,price,compareAtPrice:discountPercent>0?basePrice:null,categories:[row.category],accent:row.accent||'#b9f66a',imageUrl,imageAlt:row.image_alt||row.name,ram:memory,ramGb:Number(ramMatch?.[0]||0),storage,storageShort:storageMatch?.[0]||storage,storageGb:storageMatch?.[0]?(Number(storageMatch[0].match(/\d+/)[0])*(/TB/i.test(storageMatch[0])?1024:1)):0,screen:display,screenShort:screenMatch?`${screenMatch[0]}-inch`:display,screenInches:Number(screenMatch?.[0]||0),cpu:specs.processor||'—',gpu:specs.graphics||'Integrated graphics',graphicsType:specs.graphics_type||'integrated',blurb:specs.description||row.title||row.name,features:Array.isArray(row.features)?row.features:[],specs:{...specs,processor:specs.processor||'—',graphics:specs.graphics||'—',display,memory,storage,battery:specs.battery||'—',charging:specs.charging||'—',cooling:specs.cooling||'—',body:specs.body||'—',notes:[specs.ports,specs.upgrade_limit,specs.warranty,specs.weight].filter(Boolean).join(' · ')||'—'},isStoreProduct:!guideNumber,guideNumber};product.weightKgMax=productWeightKg(product);product.upgradeKind=productUpgradeKind(product);return product;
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
function productCard(p){const wished=read('wishlist',[]).includes(p.id),compared=read('compare',[]).includes(p.id);const label=p.isStoreProduct?'HASHTAG PRODUCT':`${escapeHTML(p.badge)} / CONCEPT ${String(p.guideNumber).padStart(3,'0')}`,savings=Math.max(0,Number(p.basePrice||p.price)-Number(p.price));return `<article class="product-card"><div class="product-art"><a class="product-art-link" href="/product.html?id=${encodeURIComponent(p.id)}"><span class="product-tag">${label}</span>${p.imageUrl?`<img class="product-photo" src="${escapeHTML(p.imageUrl)}" alt="${escapeHTML(p.imageAlt||p.name)}" loading="lazy">`:device(p.accent)}</a><button class="product-wish ${wished?'active':''}" data-wish="${escapeHTML(p.id)}" aria-label="Toggle wishlist" type="button">${wished?'♥':'♡'}</button></div><div class="product-copy"><div class="product-use">${escapeHTML(p.use)}</div><a href="/product.html?id=${encodeURIComponent(p.id)}"><h3>${escapeHTML(p.name)}</h3></a><p class="product-short">${escapeHTML(p.title)}</p><div class="product-specs"><span class="spec-chip">${escapeHTML(p.ramGb??'—')} GB RAM</span><span class="spec-chip">${escapeHTML(p.storageShort||'Storage —')}</span><span class="spec-chip">${escapeHTML(p.screenShort||'Display —')}</span><span class="spec-chip">${p.graphicsType==='dedicated'?'Dedicated GPU':'Integrated GPU'}</span></div><div class="product-price"><b>${money(p.price)}</b>${p.discountPercent>0?`<del>${money(p.basePrice)}</del><span>${Number(p.discountPercent)}% off · save ${money(savings)}</span>`:`<span>${p.isStoreProduct?'Price set by HASHTAG':'draft estimate · tax extra'}</span>`}</div><div class="product-actions"><a class="button button-outline" href="/product.html?id=${encodeURIComponent(p.id)}">View details <span>↗</span></a><button class="button button-outline compare-toggle ${compared?'is-selected':''}" type="button" data-compare="${escapeHTML(p.id)}" aria-pressed="${compared}">${compared?'Added to compare':'Compare'}</button><button class="button button-primary" data-add="${escapeHTML(p.id)}">Add to bag <span>＋</span></button></div></div></article>`}
function renderAuthNav(session){const actions=$('.header-actions');if(!actions||!actions.querySelector('.bag-link')||document.body.dataset.page==='admin')return;actions.querySelectorAll('[data-auth-nav-item],a.auth-signup,a[href="/signin.html"],a[href="/signup.html"],a[href="/account.html"]').forEach(el=>el.remove());const bag=actions.querySelector('.bag-link');const add=(el)=>actions.insertBefore(el,bag||null);if(session?.user){const account=document.createElement('a');account.className='icon-link';account.href='/account.html';account.dataset.authNavItem='true';account.textContent='Account ↗';add(account);const signout=document.createElement('button');signout.className='auth-shortcut auth-signout';signout.type='button';signout.dataset.authNavItem='true';signout.textContent='Sign out';signout.addEventListener('click',async()=>{signout.disabled=true;signout.textContent='Signing out…';const {error}=await supabase.auth.signOut({scope:'local'});if(error){signout.disabled=false;signout.textContent='Sign out';toast(error.message);return}window.location.assign('/signin.html?signedout=1')});add(signout)}else{const signin=document.createElement('a');signin.className='auth-shortcut';signin.href='/signin.html';signin.dataset.authNavItem='true';signin.textContent='Sign in';add(signin);const signup=document.createElement('a');signup.className='auth-shortcut';signup.href='/signup.html';signup.dataset.authNavItem='true';signup.textContent='Create account';add(signup)}}
function initHeader(){updateBagCount();if(!window.__hashtagCartStorageSync){window.__hashtagCartStorageSync=true;window.addEventListener('storage',event=>{if(event.key===cartStorageKey()||event.key==='ht.cart')updateBagCount()})}const menu=$('.menu-toggle');if(menu&&!menu.dataset.bound){menu.addEventListener('click',()=>$('.main-nav')?.classList.toggle('open'));menu.dataset.bound='true'}if(!window.__hashtagAuthHeader){window.__hashtagAuthHeader=true;if(isConfigured){supabase.auth.getSession().then(({data})=>{setCartUser(data.session?.user?.id||null);renderAuthNav(data.session)}).catch(()=>{setCartUser(null);renderAuthNav(null)});supabase.auth.onAuthStateChange((_event,session)=>{setCartUser(session?.user?.id||null);renderAuthNav(session)})}else renderAuthNav(null)}if(window.__hashtagHeaderEvents)return;window.__hashtagHeaderEvents=true;document.addEventListener('click',async e=>{const add=e.target.closest('[data-add]');if(add){e.preventDefault();const cart=normalizeCart(),id=add.dataset.add,found=cart.find(x=>x.id===id);found?found.qty++:cart.push({id,qty:1});write('cart',cart);initHeader();toast('Added to your bag.');return}const wish=e.target.closest('[data-wish]');if(wish){e.preventDefault();const id=wish.dataset.wish;let list=read('wishlist',[]);const removing=list.includes(id);list=removing?list.filter(x=>x!==id):[...list,id];write('wishlist',list);wish.classList.toggle('active',!removing);wish.textContent=removing?'♡':'♥';wish.setAttribute('aria-pressed',String(!removing));if(isConfigured){const {data:{user}}=await supabase.auth.getUser();if(user){const result=removing?await supabase.from('saved_laptops').delete().eq('user_id',user.id).eq('product_id',id):await supabase.from('saved_laptops').upsert({user_id:user.id,product_id:id},{onConflict:'user_id,product_id',ignoreDuplicates:true});if(result.error){const restored=removing?[...list,id]:list.filter(x=>x!==id);write('wishlist',restored);wish.classList.toggle('active',restored.includes(id));wish.textContent=restored.includes(id)?'♥':'♡';toast('Could not sync your saved laptop. Please sign in again and retry.');return}}}toast(removing?'Removed from saved laptops.':'Saved to your laptops.')}})}
function initHome(){const target=$('#featured-products');if(target){const featured=[...PRODUCT_LIST.filter(p=>p.isStoreProduct).slice(0,2),...['guide-001','guide-011','guide-021','guide-051'].map(id=>PRODUCT_LIST.find(p=>p.id===id)).filter(Boolean)].slice(0,4);target.innerHTML=featured.map(productCard).join('')}}
function initCatalog(){
  const params=new URLSearchParams(location.search),cat=params.get('category')||'all';
  const names={all:['Explore all','products & concepts.','Shop HASHTAG listings alongside the 100 specification combinations from the supplied guide. Guide combinations are illustrative estimates, not verified sale SKUs.'],student:['For students,','start curious.','Everyday combinations for study and daily use. Check the details carefully: the guide includes higher-memory reference specs.'],professional:['For work,','make space.','Business-focused reference combinations for office work, calls, security and travel.'],programming:['For developers,','build more.','Programming configurations for IDEs, containers, local servers and multitasking.'],creator:['For creators,','see in colour.','Photo and design combinations focused on colour, display quality and memory.'],video:['For studios,','render more.','Video and motion-graphics combinations with dedicated graphics and stronger cooling.'],gaming:['For gaming,','turn it up.','Gaming and performance combinations with dedicated graphics.'],engineering:['For engineering,','build in 3D.','CAD, 3D and engineering-oriented workstation combinations.'],travel:['For travel,','carry less.','Portable, integrated-graphics combinations with power-efficient displays. Battery estimates are guide targets, not test results.'],ai:['For local AI,','think bigger.','AI and machine-learning combinations with large memory, storage and dedicated graphics.'],convertible:['For touch,','stay flexible.','Premium touchscreen and pen-capable 2-in-1 reference combinations.']};
  const title=$('#catalog-title'),desc=$('#catalog-description'),count=$('#product-count'),grid=$('#catalog-products');
  const data=names[cat]||names.all;
  if(title)title.innerHTML=`${data[0]} <em>${data[1]}</em>`;
  if(desc)desc.textContent=data[2];
  const comparePanel=$('#compare-panel'),compareResults=$('#compare-results');
  const renderCompare=()=>{
    if(!comparePanel||!compareResults)return;
    const selected=read('compare',[]).map(id=>PRODUCT_LIST.find(product=>product.id===id)).filter(Boolean);
    comparePanel.hidden=selected.length===0;
    if(!selected.length){compareResults.innerHTML='';return;}
    const specs=[['Use','use'],['Estimated base price','price'],['RAM','ram'],['SSD','storage'],['Screen','screen'],['Graphics','gpu'],['Processor','cpu'],['Upgrade / care notes','features']];
    compareResults.innerHTML=`<table class="compare-table"><thead><tr><th>Specification</th>${selected.map(p=>`<th>${escapeHTML(p.name)}<small>${escapeHTML(p.title)}</small></th>`).join('')}</tr></thead><tbody>${specs.map(([label,key])=>`<tr><th>${escapeHTML(label)}</th>${selected.map(p=>`<td>${key==='price'?`${money(p.price)} · tax extra`:key==='features'?escapeHTML(p.features.join(' · ')):escapeHTML(p[key])}</td>`).join('')}</tr>`).join('')}</tbody></table><p class="summary-note">All values are proposed estimates. Final specs, upgrade paths, warranty, stock and prices must be confirmed against the exact model.</p>`;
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
    if(count){const storeCount=list.filter(product=>product.isStoreProduct).length,guideCount=list.length-storeCount;count.textContent=`${storeCount} HASHTAG product${storeCount===1?'':'s'} · ${guideCount} guide combination${guideCount===1?'':'s'} · showing ${list.length?((catalogPage-1)*pageSize+1):0}–${Math.min(catalogPage*pageSize,list.length)}`;}
    if(grid)grid.innerHTML=list.length?list.slice((catalogPage-1)*pageSize,catalogPage*pageSize).map(productCard).join(''):'<div class="empty-state">No laptops match those filters. Try clearing one or two.</div>';
    if(pagination)pagination.innerHTML=totalPages>1?`<button class="button button-outline" type="button" data-catalog-page="${catalogPage-1}" ${catalogPage===1?'disabled':''}>← Previous</button><span>Page ${catalogPage} of ${totalPages}</span><button class="button button-outline" type="button" data-catalog-page="${catalogPage+1}" ${catalogPage===totalPages?'disabled':''}>Next →</button>`:'';
    renderCompare();
  };
  window.__renderCatalog=render;
  render();
  pagination?.addEventListener('click',event=>{const button=event.target.closest('[data-catalog-page]');if(!button||button.disabled)return;catalogPage=Number(button.dataset.catalogPage);render();$('#catalog-products')?.scrollIntoView({behavior:'smooth',block:'start'});});
  $$('#category-tabs a').forEach(a=>a.classList.toggle('active',a.dataset.category===cat));
  ['catalog-search','catalog-ram','catalog-graphics','catalog-storage','catalog-screen-size','catalog-weight','catalog-upgrade','catalog-price-range','catalog-sort'].forEach(id=>$('#'+id)?.addEventListener(id==='catalog-search'?'input':'change',()=>{catalogPage=1;render()}));
  $('#clear-catalog-filters')?.addEventListener('click',()=>{if($('#catalog-search'))$('#catalog-search').value='';['catalog-ram','catalog-graphics','catalog-storage','catalog-screen-size','catalog-weight','catalog-upgrade','catalog-price-range'].forEach(id=>{if($('#'+id))$('#'+id).value='any'});if($('#catalog-sort'))$('#catalog-sort').value='recommended';catalogPage=1;render();});
  $('#clear-compare')?.addEventListener('click',()=>{write('compare',[]);render();});
  $('#laptop-finder')?.addEventListener('submit',event=>{
    event.preventDefault();
    const values=new FormData(event.currentTarget),use=String(values.get('use')),screen=String(values.get('screen')),budget=String(values.get('budget'));
    let matches=cat==='all'?PRODUCT_LIST:PRODUCT_LIST.filter(p=>p.categories.includes(cat));
    if(use!=='all')matches=matches.filter(p=>p.categories.includes(use));
    if(screen!=='any')matches=matches.filter(p=>String(p.screenInches)===screen||p.screen.includes(screen));
    if(budget!=='any')matches=matches.filter(p=>p.price<=Number(budget));
    const result=$('#finder-results'),totalMatches=matches.length,visibleMatches=matches.slice(0,8);
    if(!result)return;
    result.hidden=false;
    result.innerHTML=`<div class="finder-result-heading"><h3>${totalMatches?`${totalMatches} reference match${totalMatches===1?'':'es'}`:'No exact reference match yet'}</h3><p class="summary-note">Showing up to 8 matches. These use draft prices and guide specifications; supplier SKUs and stock are not confirmed.</p></div>${totalMatches?`<div class="product-grid product-grid-catalog">${visibleMatches.map(productCard).join('')}</div>`:'<p class="summary-note">Try a different screen size or a wider budget, or browse all 100 combinations below.</p>'}`;
  });
}
function initProduct(){const id=new URLSearchParams(location.search).get('id')||'guide-001',p=PRODUCT_LIST.find(x=>x.id===id)||PRODUCT_LIST[0],target=$('#product-detail');if(!target||!p)return;$('#product-breadcrumb')?.replaceChildren(document.createTextNode(p.name));document.title=`${p.name} — HASHTAG`;const rows=[['Processor / chip',p.specs.processor],['Graphics',p.specs.graphics],['Display',p.specs.display],['Memory',p.specs.memory],['Storage',p.specs.storage],['Battery',p.specs.battery],['Charging',p.specs.charging],['Cooling',p.specs.cooling],['Body / design',p.specs.body],['Ports / connectivity',p.specs.ports||p.specs.notes],['Weight',p.specs.weight],['Warranty',p.specs.warranty],['Upgrade limit',p.specs.upgrade_limit],['Other features',p.features.join(' · ')]];const shownRows=rows.filter(([,value])=>String(value||'').trim()&&value!=='—'),savings=Math.max(0,Number(p.basePrice||p.price)-Number(p.price));target.innerHTML=`<div class="product-stage">${p.imageUrl?`<img class="product-photo product-photo-detail" src="${escapeHTML(p.imageUrl)}" alt="${escapeHTML(p.imageAlt||p.name)}">`:`${p.isStoreProduct?device(p.accent):`<span class="stage-model">GUIDE COMBINATION ${String(p.guideNumber).padStart(3,'0')}</span>${device(p.accent)}`}`}<span class="stage-caption">HASHTAG · ${p.isStoreProduct?'PRODUCT':'CONCEPT CONFIGURATION'}</span></div><div class="product-detail-copy"><p class="eyebrow">${escapeHTML(p.use)}${p.isStoreProduct?' · HASHTAG product':' · reference combination'}</p><h1>${escapeHTML(p.name)}<br><em>${escapeHTML(p.title)}</em></h1><p class="detail-subtitle">${escapeHTML(p.blurb)}</p><div class="detail-price">${money(p.price)}${p.discountPercent>0?` <del>${money(p.basePrice)}</del>`:''}</div><div class="tax-caption">${p.discountPercent>0?`${Number(p.discountPercent)}% discount · You save ${money(savings)} · `:''}${p.isStoreProduct?'Price set by HASHTAG':'HASHTAG draft estimate · not a supplier quote'} · tax extra</div><div class="detail-config"><label>Configuration</label><div>${escapeHTML(p.ram)} · ${escapeHTML(p.storage)}</div></div><h2 class="product-spec-heading">Full specification</h2><dl class="product-techspecs">${shownRows.map(([label,value])=>`<div><dt>${escapeHTML(label)}</dt><dd>${escapeHTML(value)}</dd></div>`).join('')}</dl><div class="detail-actions"><button class="button button-primary" data-add="${escapeHTML(p.id)}">Add to bag <span>＋</span></button><button class="button button-outline" data-wish="${escapeHTML(p.id)}" aria-pressed="${read('wishlist',[]).includes(p.id)}">${read('wishlist',[]).includes(p.id)?'♥ Saved':'♡ Wishlist'}</button></div><p class="detail-disclaimer">${p.isStoreProduct?'Specifications and availability are managed by HASHTAG and confirmed before accepting your order request.':'The supplied guide describes brand-neutral example combinations, not confirmed HASHTAG products. This is a draft estimate; exact components, upgrades, availability and warranty must be confirmed.'} Prices exclude tax.</p></div>`}
function initCompareActions(){document.addEventListener('click',event=>{const button=event.target.closest('[data-compare]');if(!button)return;event.preventDefault();let ids=read('compare',[]);if(ids.includes(button.dataset.compare))ids=ids.filter(id=>id!==button.dataset.compare);else if(ids.length>=3){toast('Compare up to three laptops at a time.');return;}else ids.push(button.dataset.compare);write('compare',ids);window.__renderCatalog?.();});}
async function getCart(){const items=normalizeCart(),missing=items.filter(item=>!PRODUCT_LIST.some(product=>product.id===item.id)).map(item=>item.id);if(missing.length&&isConfigured){const {data,error}=await supabase.from('store_products').select('*').in('id',missing);if(error)throw error;(data||[]).map(mapStoreProduct).forEach(product=>{if(!PRODUCT_LIST.some(row=>row.id===product.id)){PRODUCT_LIST.push(product);PRODUCT_IDS.add(product.id)}})}return items.map(item=>({...item,product:PRODUCT_LIST.find(product=>product.id===item.id)||null}))}
document.addEventListener('DOMContentLoaded',async()=>{
  initHeader();initCompareActions();
  const page=document.body.dataset.page||'';
  if(['home','catalog','product','checkout','account','repair','support','signin','signup','technician','technician-signin','technician-signup','admin'].includes(page))initAppInstallPrompt();
  if(['home','catalog','product','checkout','account','repair'].includes(page)){
    const {PRODUCTS}=await import('./products.js');
    GUIDE_PRODUCTS=PRODUCTS.map(product=>({...product,specs:{...product.specs,body:productBodyLabel(product)||product.specs?.body||'',weight:productWeightLabel(product)||product.specs?.weight||''},basePrice:product.price,discountPercent:5,compareAtPrice:product.price,price:Math.round(product.price*.95),weightKgMax:productWeightKg(product),upgradeKind:productUpgradeKind(product)}));
    PRODUCT_LIST.splice(0,PRODUCT_LIST.length,...GUIDE_PRODUCTS);PRODUCT_IDS.clear();PRODUCT_LIST.forEach(product=>PRODUCT_IDS.add(product.id));catalogReady=true;
    initHome();initCatalog();initProduct();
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
