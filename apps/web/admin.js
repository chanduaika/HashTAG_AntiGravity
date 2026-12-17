import { isConfigured, supabase } from './supabase.js';
import { withReadDeadline } from './async-utils.js';

const $ = (selector, scope = document) => scope.querySelector(selector);
const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const money = value => '₹' + Number(value || 0).toLocaleString('en-IN');
const date = value => value ? new Date(value).toLocaleString('en-IN', {dateStyle:'medium',timeStyle:'short'}) : '—';
const notice = (text, error = false) => { const node = $('#admin-notice'); if (node) { node.textContent = text; node.hidden = !text; node.classList.toggle('is-error', error); } };
let owner = null;
let activeView = 'overview';
let showArchivedOrders = false;
let showArchivedProducts = false;
let adminProductRows = [];
let adminOperationsChannel = null;
let adminOverviewRefreshTimer = null;

function renderSignIn(message = '') {
  const root = $('#admin-content');
  root.innerHTML = `<section class="admin-login flow-panel"><p class="eyebrow">OWNER CONSOLE</p><h2>Admin sign in.</h2><p class="summary-note">Use your authorized HASHTAG account. Admin access is granted to your account by the database and is never set by a signup form.</p><form id="admin-login-form"><div class="field"><label>Email address</label><input name="email" type="email" autocomplete="username" required></div><div class="field"><label>Password</label><input name="password" type="password" autocomplete="current-password" required></div><p class="form-message" id="admin-login-message" role="alert">${esc(message)}</p><button class="button button-primary flow-submit" type="submit">Sign in to admin ↗</button></form><button class="text-link admin-forgot-link" type="button" id="admin-forgot-password">Forgot password?</button><p class="summary-note">Technician and customer accounts do not have admin access.</p></section>`;
  $('#admin-login-form', root).addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget, button = form.querySelector('[type=submit]'), message = $('#admin-login-message');
    const values = new FormData(form);
    button.disabled = true;
    message.textContent = 'Signing in securely…';
    try{
      const {data,error} = await supabase.auth.signInWithPassword({email:String(values.get('email')).trim().toLowerCase(),password:String(values.get('password'))});
      if (error) throw error;
      const allowed = await getAdmin(data.user);
      if (!allowed) {
        await supabase.auth.signOut({scope:'local'});
        message.textContent = 'This account is not authorized for the admin dashboard.';
        button.disabled = false;
        return;
      }
      owner = data.user;
      renderDashboard();
    }catch(error){
      await supabase.auth.signOut({scope:'local'}).catch(()=>{});
      message.textContent=`Could not verify admin access. ${error?.message||'Check your connection and retry.'}`;
      button.disabled=false;
    }
  });
  $('#admin-forgot-password', root).addEventListener('click', async event => {
    const button=event.currentTarget, form=$('#admin-login-form'), email=String(new FormData(form).get('email')||'').trim().toLowerCase(), message=$('#admin-login-message');
    const emailInput=form.querySelector('[name=email]');
    if(!emailInput.checkValidity()){message.textContent='Enter your account email first.';emailInput.focus();return;}
    button.disabled=true;
    message.textContent='Sending password reset instructions…';
    try{const {error}=await supabase.auth.resetPasswordForEmail(email,{redirectTo:`${location.origin}/admin.html?recover=1`});
      message.textContent=error?`Could not send a reset email: ${error.message}`:'If an account exists for that address, password reset instructions have been sent. Check your inbox and spam folder.';
    }catch(error){message.textContent=`Could not send a reset email: ${error?.message||'Check your connection and retry.'}`;}
    finally{button.disabled=false;}
  });
}

function renderPasswordRecovery() {
  const root=$('#admin-content');
  root.innerHTML=`<section class="admin-login flow-panel"><p class="eyebrow">SECURE PASSWORD RESET</p><h2>Choose a new password.</h2><p class="summary-note">Create a new password for your HASHTAG account. It will also be used for admin sign-in.</p><form id="admin-password-reset-form"><div class="field"><label>New password</label><input name="password" type="password" autocomplete="new-password" minlength="8" required></div><div class="field"><label>Confirm new password</label><input name="password_confirm" type="password" autocomplete="new-password" minlength="8" required></div><p class="form-message" id="admin-reset-message" role="alert"></p><button class="button button-primary flow-submit" type="submit">Save new password ↗</button></form></section>`;
  $('#admin-password-reset-form',root).addEventListener('submit',async event=>{
    event.preventDefault();
    const form=event.currentTarget,values=new FormData(form),message=$('#admin-reset-message'),button=form.querySelector('[type=submit]');
    if(values.get('password')!==values.get('password_confirm')){message.textContent='The passwords do not match.';return;}
    button.disabled=true;message.textContent='Updating your password…';
    try{const {data,error}=await supabase.auth.updateUser({password:String(values.get('password'))});
      if(error)throw error;
      if(!await getAdmin(data.user)){await supabase.auth.signOut({scope:'local'});renderSignIn('Password changed, but this account does not have admin access.');return;}
      owner=data.user;history.replaceState(null,'',location.pathname);renderDashboard();
    }catch(error){message.textContent=error?.message||'Could not update your password. Check your connection and retry.';button.disabled=false;}
  });
}

async function getAdmin(user) {
  if (!user) return false;
  const {data,error} = await supabase.from('hashtag_admins').select('user_id,role').eq('user_id',user.id).maybeSingle();
  if (error) throw error;
  return Boolean(data && ['owner','admin'].includes(data.role));
}

function renderDashboard() {
  const root = $('#admin-content');
  root.innerHTML = `<div class="admin-console"><aside class="admin-sidebar"><p class="admin-sidebar-label">WORKSPACE</p><button class="admin-nav-item is-active" data-admin-view="overview">Overview</button><button class="admin-nav-item" data-admin-view="orders">Orders & delivery</button><button class="admin-nav-item" data-admin-view="products">Catalog & products</button><button class="admin-nav-item" data-admin-view="stock">Stock & suppliers</button><button class="admin-nav-item" data-admin-view="applications">Technician applications <span id="admin-pending-badge">—</span></button><button class="admin-nav-item" data-admin-view="technicians">Technicians</button><button class="admin-nav-item" data-admin-view="service">Repair operations</button><button class="admin-nav-item" data-admin-view="support">Customer support</button><button class="admin-nav-item" data-admin-view="coverage">Delivery PIN coverage</button><button class="admin-nav-item" data-admin-view="audit">Admin activity</button><hr><p class="admin-sidebar-label">REPORTS</p><button class="admin-nav-item" data-admin-view="roadmap">Feature plan</button></aside><section class="admin-main"><header class="admin-toolbar"><div><span class="admin-overline">SIGNED IN AS OWNER</span><strong>${esc(owner?.email)}</strong></div><button class="button button-outline" id="admin-signout">Sign out</button></header><div id="admin-notice" class="admin-notice" role="status" hidden></div><div id="admin-live-updates" class="admin-live-updates" role="status" hidden><span>New order or service activity is available.</span><button class="button button-outline admin-small-button" type="button" data-admin-live-refresh>Refresh this view</button></div><div id="admin-view-content"><div class="empty-state">Loading operations…</div></div></section></div>`;
  if (adminOperationsChannel) supabase.removeChannel(adminOperationsChannel).catch(() => {});
  $('#admin-signout').addEventListener('click', async () => { if(adminOperationsChannel){await supabase.removeChannel(adminOperationsChannel).catch(()=>{});adminOperationsChannel=null;} await supabase.auth.signOut({scope:'local'}); owner=null; renderSignIn(); });
  root.onclick = async event => {try{await handleDashboardClick(event);}catch(error){console.error('Admin action failed',error);notice(`That action could not finish: ${error?.message||'Check your connection and retry.'}`,true);const button=event.target.closest('button');if(button)button.disabled=false;}};
  loadView('overview');
  subscribeAdminOperations();
}

function subscribeAdminOperations() {
  if (!owner) return;
  const changed = () => {
    const banner=$('#admin-live-updates');
    if(activeView==='overview'){
      if(banner){banner.hidden=false;banner.querySelector('span').textContent='New order or service activity received. Updating dashboard metrics…';}
      window.clearTimeout(adminOverviewRefreshTimer);
      adminOverviewRefreshTimer=window.setTimeout(async()=>{
        if(activeView!=='overview')return;
        await loadView('overview');
        if(banner){banner.querySelector('span').textContent='Dashboard metrics updated from new activity.';window.setTimeout(()=>{if(activeView==='overview')banner.hidden=true;},3500);}
      },400);
      return;
    }
    if(banner){banner.querySelector('span').textContent='New order or service activity is available.';banner.hidden=false;}
  };
  adminOperationsChannel=supabase.channel(`admin-operations-${owner.id}`);
  for (const table of ['orders','repair_requests','repair_estimates','repair_payments','support_cases','technician_applications']) {
    adminOperationsChannel.on('postgres_changes',{event:'*',schema:'public',table},changed);
  }
  adminOperationsChannel.subscribe(status=>{
    if(status==='CHANNEL_ERROR'||status==='TIMED_OUT') notice('Live updates are temporarily unavailable. Use Refresh to reload the current admin view.',true);
  });
}

async function handleDashboardClick(event) {
  const liveRefresh=event.target.closest('[data-admin-live-refresh]');
  if(liveRefresh){liveRefresh.disabled=true;await loadView(activeView);const banner=$('#admin-live-updates');if(banner)banner.hidden=true;liveRefresh.disabled=false;return;}
  const recordLink=event.target.closest('[data-admin-open-record]');
  if(recordLink){
    activeView=recordLink.dataset.adminOpenRecord;
    $$('.admin-nav-item').forEach(item=>item.classList.toggle('is-active',item.dataset.adminView===activeView));
    await loadView(activeView,recordLink.dataset.recordId,{clearNotice:true});
    const content=$('#admin-view-content'),selectors={orders:['[data-order-id]','orderId'],service:['[data-repair-id]','repairId'],support:['[data-support-case-id]','supportCaseId']},[selector,key]=selectors[activeView]||[];
    const target=selector?[...content.querySelectorAll(selector)].find(node=>node.dataset[key]===recordLink.dataset.recordId):null;
    if(target){if(target instanceof HTMLDetailsElement)target.open=true;target.scrollIntoView({behavior:'smooth',block:'center'});}
    else notice('That record is not in the current list. Refresh the view and search again.',true);
    return;
  }
  const nav = event.target.closest('[data-admin-view]');
  if (nav) {
    activeView = nav.dataset.adminView;
    $$('.admin-nav-item').forEach(item => item.classList.toggle('is-active', item === nav));
    await loadView(activeView,null,{clearNotice:true});
    return;
  }
  const decision = event.target.closest('[data-review-application]');
  if (decision) {
    const id=decision.dataset.userId, choice=decision.dataset.reviewApplication;
    const person=decision.dataset.person;
    if (!window.confirm(`${choice === 'approved' ? 'Approve' : 'Reject'} the technician application for ${person}?`)) return;
    decision.disabled=true;
    const {error}=await supabase.rpc('admin_review_technician_application',{p_user_id:id,p_decision:choice});
    if (error) { notice(`Could not update application: ${error.message}`,true); decision.disabled=false; return; }
    notice(`Application ${choice}.`);
    await loadView(activeView);
    return;
  }
  const toggle = event.target.closest('[data-toggle-technician]');
  if (toggle) {
    const next=toggle.dataset.active!=='true',id=toggle.dataset.userId;
    if (!window.confirm(`${next?'Reactivate':'Suspend'} this technician's dashboard access?`)) return;
    toggle.disabled=true;
    const {error}=await supabase.rpc('admin_set_technician_active',{p_user_id:id,p_is_active:next});
    if (error) { notice(`Could not update technician: ${error.message}`,true); toggle.disabled=false; return; }
    notice(`Technician ${next?'reactivated':'suspended'}.`);
    await loadView(activeView);
    return;
  }
  const coverageToggle=event.target.closest('[data-toggle-pin]');
  if(coverageToggle){
    const enabled=coverageToggle.dataset.enabled!=='true';coverageToggle.disabled=true;
    const {error}=await supabase.from('delivery_pin_coverage').update({delivery_enabled:enabled,updated_by:owner.id,updated_at:new Date().toISOString()}).eq('postal_code',coverageToggle.dataset.togglePin);
    if(error){notice(`Could not update PIN coverage: ${error.message}`,true);coverageToggle.disabled=false;return;}
    notice(`PIN ${coverageToggle.dataset.togglePin} ${enabled?'enabled':'disabled'}.`);await loadView('coverage');return;
  }
  const coverageDelete=event.target.closest('[data-delete-pin]');
  if(coverageDelete){
    if(!window.confirm(`Remove PIN ${coverageDelete.dataset.deletePin} from the coverage list?`))return;coverageDelete.disabled=true;
    const {error}=await supabase.from('delivery_pin_coverage').delete().eq('postal_code',coverageDelete.dataset.deletePin);
    if(error){notice(`Could not remove coverage PIN: ${error.message}`,true);coverageDelete.disabled=false;return;}
    notice('Coverage PIN removed.');await loadView('coverage');return;
  }
  const archiveOrder = event.target.closest('[data-archive-order]');
  if (archiveOrder) {
    const id=archiveOrder.dataset.archiveOrder, restore=archiveOrder.dataset.restore==='true';
    if (!window.confirm(restore?'Restore this order to active order management?':'Remove this order from active management? It will be archived and can be restored later.')) return;
    archiveOrder.disabled=true;
    const {error}=await supabase.rpc(restore?'admin_restore_store_order':'admin_archive_store_order',{p_order_id:id});
    if(error){notice(`Could not ${restore?'restore':'archive'} order: ${error.message}`,true);archiveOrder.disabled=false;return;}
    notice(restore?'Order restored.':'Order archived. Its timeline and financial history are retained.');
    await loadView('orders');
    return;
  }
  const archiveProduct=event.target.closest('[data-archive-product]');
  if(archiveProduct){
    const id=archiveProduct.dataset.archiveProduct,restore=archiveProduct.dataset.restore==='true',row=adminProductRows.find(product=>product.id===id);
    if(!row)return;
    if(!window.confirm(restore?`Restore ${row.name} to the product list?`:`Delete ${row.name}? It will be removed from customer pages and kept in the archived list.`))return;
    archiveProduct.disabled=true;
    const now=restore?null:new Date().toISOString();
    const {error}=await supabase.from('store_products').update({archived_at:now,archived_by:restore?null:owner.id}).eq('id',id);
    if(error){notice(`Could not ${restore?'restore':'delete'} product: ${error.message}`,true);archiveProduct.disabled=false;return;}
    const audit=await supabase.from('store_admin_audit').insert({actor_id:owner.id,action:restore?'product_restored':'product_archived',target_type:'product',target_id:id,details:{name:row.name}});
    if(audit.error)console.warn('Product archive saved but audit entry failed',audit.error.message);
    notice(restore?'Product restored.':`${row.name} deleted from the customer catalog and archived.`);
    await window.__reloadStoreProducts?.();await loadView('products');return;
  }
  const editProduct = event.target.closest('[data-edit-product]');
  if (editProduct) {
    const product=adminProductRows.find(row=>row.id===editProduct.dataset.editProduct);
    const form=$('#admin-product-form');
    if(!product||!form)return;
    form.dataset.productId=product.id;
    $('#admin-product-editor').hidden=false;
    const specs=product.specifications||{};
    for(const [key,value] of Object.entries({name:product.name,title:product.title,use_case:product.use_case,category:product.category,badge:product.badge,price:product.price,discount_percent:product.discount_percent??5,description:specs.description||'',processor:specs.processor||'',graphics:specs.graphics||'',graphics_type:specs.graphics_type||'integrated',display:specs.display||'',memory:specs.memory||'',storage:specs.storage||'',battery:specs.battery||'',charging:specs.charging||'',cooling:specs.cooling||'',body:specs.body||'',ports:specs.ports||specs.notes||'',weight:specs.weight||'',warranty:specs.warranty||'',upgrade_limit:specs.upgrade_limit||'',features:product.features||[],image_alt:product.image_alt||'',accent:product.accent||'#b9f66a',is_active:product.is_active})){
      const input=form.elements.namedItem(key);if(!input)continue;
      if(input.type==='checkbox')input.checked=Boolean(value);
      else if(input.multiple){const selected=new Set(Array.isArray(value)?value:[]);[...input.options].forEach(option=>option.selected=selected.has(option.value));}
      else if(input.tagName==='SELECT'&&![...input.options].some(option=>option.value===String(value))){input.value='__custom';const custom=form.elements.namedItem(`${key}_custom`);if(custom){custom.value=value;custom.hidden=false;custom.required=input.required;}}
      else input.value=value;
    }
    const discountSelect=form.elements.namedItem('discount_percent'),discountCustom=form.elements.namedItem('discount_percent_custom');if(discountSelect.value==='__custom'){discountCustom.value=product.discount_percent;discountCustom.hidden=false;discountCustom.required=true;}
    form.querySelectorAll('[data-spec-select]').forEach(select=>{if(select.value==='__custom'){const custom=form.elements.namedItem(`${select.name}_custom`);if(custom){custom.hidden=false;custom.required=select.required;}}});
    $('#admin-product-form-title').textContent=`Edit ${product.name}`;
    $('#admin-product-submit').textContent='Save product changes';
    $('#admin-product-cancel').hidden=false;
    $('#admin-product-discount-preview').textContent=`Customer price: ${money(Math.round(Number(product.price)*(1-Number(product.discount_percent||0)/100)))} · Save ${money(Number(product.price)-Math.round(Number(product.price)*(1-Number(product.discount_percent||0)/100)))}.`;
    $('#admin-product-image-preview').innerHTML=product.image_path?`<img src="${esc(supabase.storage.from('hashtag-product-images').getPublicUrl(product.image_path).data.publicUrl)}" alt="${esc(product.image_alt||product.name)}">`:'No product photo selected.';
    form.scrollIntoView({behavior:'smooth',block:'start'});
  }
}

async function loadView(view, focusId=null, { clearNotice = false } = {}) {
  const content=$('#admin-view-content');
  if (!content) return;
  if (clearNotice) notice('');
  content.innerHTML='<div class="empty-state">Loading…</div>';
  try {
    if (view==='overview') return await withReadDeadline(renderOverview(content),'Admin overview');
    if (view==='orders') return await withReadDeadline(renderOrders(content,focusId),'Admin orders');
    if (view==='products') return await withReadDeadline(renderProducts(content),'Admin catalog');
    if (view==='stock') return await withReadDeadline(renderStockAndCapacity(content),'Admin stock and capacity');
    if (view==='applications') return await withReadDeadline(renderApplications(content),'Technician applications');
    if (view==='technicians') return await withReadDeadline(renderTechnicians(content),'Technician list');
    if (view==='service') return await withReadDeadline(renderService(content,focusId),'Repair operations');
    if (view==='support') return await withReadDeadline(renderSupportCases(content,focusId),'Customer support');
    if (view==='coverage') return await withReadDeadline(renderCoverage(content),'Delivery coverage');
    if (view==='audit') return await withReadDeadline(renderAudit(content),'Admin activity');
    return renderRoadmap(content);
  } catch (error) {
    console.error(`Admin ${view} view failed to render`, error);
    content.innerHTML=`<div class="admin-notice is-error">This section couldn’t finish loading. ${esc(error?.message || 'Please try again.')}</div><button class="button button-outline" data-retry-admin>Try again</button>`;
    $('[data-retry-admin]', content)?.addEventListener('click', () => loadView(view));
  }
}

async function loadAllOrderMetrics(){
  const batchSize=500,all=[];
  for(let offset=0;;offset+=batchSize){
    const {data,error}=await supabase.from('orders')
      .select('id,order_number,order_status,payment_status,subtotal,confirmed_total,confirmed_tax,delivery_charge,paid_at,created_at,shipping_address')
      .is('archived_at',null).order('created_at',{ascending:false}).range(offset,offset+batchSize-1);
    if(error)return {data:null,error};
    const page=data||[];all.push(...page);
    if(page.length<batchSize)break;
  }
  return {data:all,error:null};
}

async function loadAllRows(table,columns,orderColumn='created_at',tieBreakColumn='id'){
  const batchSize=500,all=[];
  for(let offset=0;;offset+=batchSize){
    let query=supabase.from(table).select(columns).order(orderColumn,{ascending:false});
    if(tieBreakColumn)query=query.order(tieBreakColumn,{ascending:true});
    const {data,error}=await query.range(offset,offset+batchSize-1);
    if(error)return {data:null,error};
    const page=data||[];all.push(...page);if(page.length<batchSize)break;
  }
  return {data:all,error:null};
}

async function renderOverview(content) {
  const [apps,techs,jobs,ordersResult,eventsResult,openRepairResult,estimateResult,supportDeadlineResult,repairHistoryResult,ratingResult,visitMetricsResult,stockCountMetricsResult,repairPaymentMetricsResult,commissionAdjustmentsResult,commissionSettlementsResult,stockLocationsResult,technicianBasesResult]=await Promise.all([
    supabase.from('technician_applications').select('user_id,status',{count:'exact',head:true}).eq('status','pending'),
    supabase.from('technician_profiles').select('user_id,is_active',{count:'exact',head:true}),
    supabase.from('repair_requests').select('id,ticket_number,laptop_model,issue_type,status,service_base,created_at',{count:'exact'}).order('created_at',{ascending:false}).limit(6),
    loadAllOrderMetrics(),
    supabase.from('order_status_events').select('id,order_id,event_type,message,created_at').order('created_at',{ascending:false}).limit(12),
    supabase.from('repair_requests').select('id,ticket_number,laptop_model,issue_type,status,service_base,created_at,customer_contact_at,visit_at').not('status','in','("completed","cancelled")').order('created_at',{ascending:true}).limit(500),
    supabase.from('repair_estimates').select('id,repair_request_id,total_amount,decision_due_at,status').eq('status','awaiting_customer').order('decision_due_at').limit(100),
    supabase.from('support_cases').select('id,case_number,subject,status,priority,response_due_at').not('status','in','("resolved","closed")').order('response_due_at').limit(100),
    loadAllRows('repair_requests','id,status,service_base,serial_number,issue_type,created_at,accepted_at,customer_contact_at,completed_at'),
    loadAllRows('repair_ratings','id,repair_request_id,stars,created_at'),
    loadAllRows('repair_visit_records','id,repair_request_id,outcome,visited_at','visited_at'),
    loadAllRows('store_stock_counts','id,stock_id,variance,created_at'),
    loadAllRows('repair_payments','repair_request_id,receipt_code,commission_amount,recorded_at','recorded_at','receipt_code'),
    loadAllRows('technician_commission_adjustments','id,technician_id,amount,created_at'),
    loadAllRows('technician_commission_settlements','id,technician_id,amount,paid_at','paid_at'),
    supabase.from('store_product_stock').select('id,city'),
    supabase.from('technician_profiles').select('user_id,service_base'),
  ]);
  const failedSources=[
    ['Technician applications',apps],['Technician profiles',techs],['Repair queue',jobs],['Orders',ordersResult],
    ['Order activity',eventsResult],['Open repair alerts',openRepairResult],['Pending estimates',estimateResult],
    ['Support deadlines',supportDeadlineResult],['Repair history',repairHistoryResult],['Customer ratings',ratingResult],
    ['Visit history',visitMetricsResult],['Stock count history',stockCountMetricsResult],['Repair receipts',repairPaymentMetricsResult],
    ['Commission adjustments',commissionAdjustmentsResult],['Commission payouts',commissionSettlementsResult],
    ['Product stock locations',stockLocationsResult],['Technician service bases',technicianBasesResult]
  ].filter(([,result])=>result?.error);
  if(failedSources.length){
    content.innerHTML=`<div class="admin-notice is-error"><strong>Operations data is incomplete.</strong> Some metrics are hidden so a failed query is not shown as zero: ${failedSources.map(([label,result])=>`${esc(label)} (${esc(result.error.message)})`).join(' · ')}</div><button class="button button-outline" type="button" data-retry-overview>Retry overview</button>`;
    $('[data-retry-overview]',content)?.addEventListener('click',()=>loadView('overview'));
    return;
  }
  $('#admin-pending-badge').textContent=String(apps.count||0);
  const orderRows=ordersResult.data||[];
  const orderById=new Map(orderRows.map(order=>[order.id,order]));
  const openOrders=orderRows.filter(order=>['received','confirmed','packed','out_for_delivery'].includes(order.order_status));
  const deliveredOrders=orderRows.filter(order=>order.order_status==='delivered');
  const paidOrders=orderRows.filter(order=>order.payment_status==='paid'&&order.paid_at);
  const completePaidOrders=paidOrders.filter(order=>order.confirmed_total!=null&&order.confirmed_tax!=null&&order.delivery_charge!=null);
  const revenue=completePaidOrders.reduce((sum,order)=>sum+Number(order.confirmed_total),0);
  const grossCollected=completePaidOrders.reduce((sum,order)=>sum+Number(order.confirmed_total)+Number(order.confirmed_tax)+Number(order.delivery_charge),0);
  const paidMissingQuote=paidOrders.length-completePaidOrders.length;
  const openRepairs=(jobs.data||[]).filter(item=>!['completed','cancelled'].includes(item.status)).length;
  const now=Date.now(),openRepairsAll=openRepairResult.data||[],waitingForContact=openRepairsAll.filter(r=>!r.customer_contact_at&&!['completed','cancelled'].includes(r.status)),overdueRepairs=waitingForContact.filter(r=>now-new Date(r.created_at).getTime()>=48*3600000),dueRepairs=waitingForContact.filter(r=>now-new Date(r.created_at).getTime()>=24*3600000&&now-new Date(r.created_at).getTime()<48*3600000),overdueVisits=openRepairsAll.filter(r=>r.visit_at&&new Date(r.visit_at).getTime()<now&&!['completed','cancelled'].includes(r.status)),pendingEstimates=estimateResult.data||[],overdueEstimates=pendingEstimates.filter(e=>e.decision_due_at&&new Date(e.decision_due_at).getTime()<now),supportCases=supportDeadlineResult.data||[],overdueCases=supportCases.filter(c=>new Date(c.response_due_at).getTime()<now&&!['waiting_customer','resolved','closed'].includes(c.status)),ordersAwaitingOver24h=openOrders.filter(o=>o.order_status==='received'&&now-new Date(o.created_at).getTime()>=24*3600000),repairHistory=repairHistoryResult.data||[],validOrderOutcomes=orderRows.filter(o=>['delivered','cancelled'].includes(o.order_status)),cancellations=orderRows.filter(o=>o.order_status==='cancelled'),responseSamples=repairHistory.filter(r=>r.customer_contact_at).map(r=>(new Date(r.customer_contact_at)-new Date(r.created_at))/60000).filter(n=>n>=0),completedRows=repairHistory.filter(r=>r.status==='completed'&&r.completed_at),completedSamples=completedRows.map(r=>(new Date(r.completed_at)-new Date(r.created_at))/3600000).filter(n=>n>=0),avgFirstResponse=responseSamples.length?responseSamples.reduce((a,b)=>a+b,0)/responseSamples.length:null,avgRepairHours=completedSamples.length?completedSamples.reduce((a,b)=>a+b,0)/completedSamples.length:null,avgRating=ratingResult.data?.length?ratingResult.data.reduce((n,r)=>n+Number(r.stars),0)/ratingResult.data.length:null;
  const visitCounts=new Map();for(const row of visitMetricsResult.data||[])visitCounts.set(row.repair_request_id,(visitCounts.get(row.repair_request_id)||0)+1);const completedWithVisit=completedRows.filter(row=>visitCounts.has(row.id)),firstVisitFixes=completedWithVisit.filter(row=>visitCounts.get(row.id)===1).length;
  const serialJobs=completedRows.filter(row=>String(row.serial_number||'').trim());const serialKey=row=>`${String(row.serial_number).trim().toLowerCase()}|${String(row.issue_type||'').trim().toLowerCase()}`;const repeatJobs=new Set(),lastBySerialIssue=new Map();const sortedSerialJobs=[...serialJobs].sort((a,b)=>new Date(a.completed_at)-new Date(b.completed_at));for(const current of sortedSerialJobs){const key=serialKey(current),prior=lastBySerialIssue.get(key);if(prior&&(new Date(current.completed_at)-new Date(prior.completed_at))<=30*86400000)repeatJobs.add(current.id);lastBySerialIssue.set(key,current);}
  const stockAudits=stockCountMetricsResult.data||[],stockMatchRate=stockAudits.length?stockAudits.filter(row=>Number(row.variance)===0).length/stockAudits.length*100:null;const commissionAccrued=(repairPaymentMetricsResult.data||[]).reduce((n,row)=>n+Number(row.commission_amount||0),0),commissionAdjustments=(commissionAdjustmentsResult.data||[]).reduce((n,row)=>n+Number(row.amount||0),0),commissionSettled=(commissionSettlementsResult.data||[]).reduce((n,row)=>n+Number(row.amount||0),0),commissionBalance=commissionAccrued+commissionAdjustments-commissionSettled;
  const areaReport=['Hyderabad','Visakhapatnam'].map(area=>{
    const areaOrders=orderRows.filter(order=>String(order.shipping_address?.city||'').toLowerCase()===area.toLowerCase());
    const areaPaid=areaOrders.filter(order=>order.payment_status==='paid'&&order.paid_at&&order.confirmed_total!=null&&order.confirmed_tax!=null&&order.delivery_charge!=null);
    const areaJobs=repairHistory.filter(job=>job.service_base===area),areaCompleted=areaJobs.filter(job=>job.status==='completed'&&job.completed_at),areaResponses=areaJobs.filter(job=>job.customer_contact_at).map(job=>(new Date(job.customer_contact_at)-new Date(job.created_at))/60000).filter(value=>value>=0),areaTurnarounds=areaCompleted.map(job=>(new Date(job.completed_at)-new Date(job.created_at))/3600000).filter(value=>value>=0),areaCompletedWithVisit=areaCompleted.filter(job=>visitCounts.has(job.id)),areaFirstFixes=areaCompletedWithVisit.filter(job=>visitCounts.get(job.id)===1).length,areaRatings=(ratingResult.data||[]).filter(rating=>areaJobs.some(job=>job.id===rating.repair_request_id));
    const areaSerialJobs=areaCompleted.filter(job=>String(job.serial_number||'').trim()),areaRepeatJobs=[...repeatJobs].filter(id=>areaSerialJobs.some(job=>job.id===id));
    const stockIds=new Set((stockLocationsResult.data||[]).filter(stock=>stock.city===area).map(stock=>stock.id)),areaStockAudits=(stockCountMetricsResult.data||[]).filter(row=>stockIds.has(row.stock_id)),areaTechIds=new Set((technicianBasesResult.data||[]).filter(tech=>tech.service_base===area).map(tech=>tech.user_id)),jobIds=new Set(areaJobs.map(job=>job.id));
    const areaCommissionPayments=(repairPaymentMetricsResult.data||[]).filter(payment=>jobIds.has(payment.repair_request_id)).reduce((sum,payment)=>sum+Number(payment.commission_amount||0),0),areaCommissionAdjustments=(commissionAdjustmentsResult.data||[]).filter(row=>areaTechIds.has(row.technician_id)).reduce((sum,row)=>sum+Number(row.amount||0),0),areaCommissionSettlements=(commissionSettlementsResult.data||[]).filter(row=>areaTechIds.has(row.technician_id)).reduce((sum,row)=>sum+Number(row.amount||0),0);
    return {area,orders:areaOrders.length,cancelled:areaOrders.filter(order=>order.order_status==='cancelled').length,delivered:areaOrders.filter(order=>order.order_status==='delivered').length,collected:areaPaid.reduce((sum,order)=>sum+Number(order.confirmed_total)+Number(order.confirmed_tax)+Number(order.delivery_charge),0),paidMissing:areaOrders.filter(order=>order.payment_status==='paid'&&order.paid_at&&!(order.confirmed_total!=null&&order.confirmed_tax!=null&&order.delivery_charge!=null)).length,repairs:areaJobs.length,openRepairs:areaJobs.filter(job=>!['completed','cancelled'].includes(job.status)).length,avgResponse:areaResponses.length?areaResponses.reduce((a,b)=>a+b,0)/areaResponses.length:null,avgTurnaround:areaTurnarounds.length?areaTurnarounds.reduce((a,b)=>a+b,0)/areaTurnarounds.length:null,firstFixRate:areaCompletedWithVisit.length?areaFirstFixes/areaCompletedWithVisit.length*100:null,repeatRate:areaSerialJobs.length?areaRepeatJobs.length/areaSerialJobs.length*100:null,avgRating:areaRatings.length?areaRatings.reduce((sum,row)=>sum+Number(row.stars),0)/areaRatings.length:null,stockMatchRate:areaStockAudits.length?areaStockAudits.filter(row=>Number(row.variance)===0).length/areaStockAudits.length*100:null,commissionDue:areaCommissionPayments+areaCommissionAdjustments-areaCommissionSettlements};
  });
  const areaReportCsv=[['Area','Order requests','Delivered','Cancelled','Collected amount (INR)','Paid orders missing full quote','Repair requests','Open repairs','Avg time to customer contact / visit booking (minutes)','Avg repair turnaround (hours)','First-visit fix rate (%)','Repeat repair rate within 30 days (%)','Average repair rating (/5)','Stock count match rate (%)','Unsettled technician commission (INR)'],...areaReport.map(row=>[row.area,row.orders,row.delivered,row.cancelled,row.collected.toFixed(2),row.paidMissing,row.repairs,row.openRepairs,row.avgResponse===null?'':row.avgResponse.toFixed(1),row.avgTurnaround===null?'':row.avgTurnaround.toFixed(1),row.firstFixRate===null?'':row.firstFixRate.toFixed(1),row.repeatRate===null?'':row.repeatRate.toFixed(1),row.avgRating===null?'':row.avgRating.toFixed(2),row.stockMatchRate===null?'':row.stockMatchRate.toFixed(1),row.commissionDue.toFixed(2)])].map(row=>row.map(value=>`"${String(value).replaceAll('"','""')}"`).join(',')).join('\r\n');
  const recentEvents=eventsResult.data||[];
  const orderActivity=eventsResult.error?`<div class="admin-notice is-error">Could not load the order update feed: ${esc(eventsResult.error.message)}</div>`:recentEvents.length?`<ol class="admin-order-activity-list">${recentEvents.map(event=>{const order=orderById.get(event.order_id);return `<li><div><strong>${esc(order?.order_number||'Order update')}</strong><span>${esc(event.message)}</span></div><time>${date(event.created_at)}</time></li>`;}).join('')}</ol>`:'<div class="empty-state">No order updates yet.</div>';
  const controlRowsAll=[
    ...openOrders.filter(o=>o.order_status==='received').map(o=>{const created=new Date(o.created_at).getTime(),late=now-created>=24*3600000;return {rank:late?0:4,sortAt:created,priority:late?'Order confirmation overdue':'New order received',reference:o.order_number,recordId:o.id,context:`${o.payment_status} · ${Math.floor((now-created)/3600000)}h old`,target:late?'24h+ · confirm availability and quote':'Confirm stock, delivery and final quote',view:'orders'};}),
    ...waitingForContact.map(r=>{const created=new Date(r.created_at).getTime(),age=now-created,late=age>=48*3600000,near=age>=24*3600000;return {rank:late?0:near?1:5,sortAt:created+48*3600000,priority:late?'Repair contact overdue':near?'Repair contact target approaching':'New repair request',reference:r.ticket_number,recordId:r.id,context:`${r.service_base} · ${r.laptop_model}`,target:late?`${Math.floor((age-48*3600000)/3600000)}h past 48h target`:`${Math.floor((48*3600000-age)/3600000)}h left in 48h target`,view:'service'};}),
    ...overdueVisits.map(r=>({rank:0,sortAt:new Date(r.visit_at).getTime(),priority:'Visit past due',reference:r.ticket_number,recordId:r.id,context:`${r.service_base} · ${r.laptop_model}`,target:date(r.visit_at),view:'service'})),
    ...pendingEstimates.map(e=>{const deadline=new Date(e.decision_due_at||0).getTime(),late=deadline<now;return {rank:late?1:3,sortAt:deadline,priority:late?'Estimate decision overdue':'Estimate awaiting customer',reference:e.id.slice(0,8),recordId:e.repair_request_id,context:money(e.total_amount),target:date(e.decision_due_at),view:'service'};}),
    ...supportCases.map(c=>{const deadline=new Date(c.response_due_at).getTime(),late=deadline<now&&c.status!=='waiting_customer';return {rank:late?0:c.status==='waiting_customer'?5:2,sortAt:deadline,priority:late?'Support reply overdue':c.status==='waiting_customer'?'Support waiting for customer':'Unresolved support case',reference:c.case_number,recordId:c.id,context:c.subject,target:c.status==='waiting_customer'?'Customer response pending':date(c.response_due_at),view:'support'};})
  ].sort((a,b)=>a.rank-b.rank||a.sortAt-b.sortAt);
  const controlRows=controlRowsAll.slice(0,30);
  content.innerHTML=`<div class="admin-page-heading"><div><p class="eyebrow">OPERATIONS AT A GLANCE</p><h2>Welcome back, <em>${esc(owner?.email?.split('@')[0]||'Owner')}.</em></h2><p class="summary-note">All-time figures. Revenue counts only recorded payments and excludes tax and delivery; order estimates are not counted as sales.</p></div><div class="button-row"><button class="button button-outline" id="refresh-admin-overview">Refresh</button><button class="button button-outline" data-admin-view="applications">Review applications ↗</button></div></div>
    <section class="admin-panel admin-sales-panel"><div class="admin-panel-heading"><div><p class="admin-overline">SALES · ALL TIME</p><h3>Orders & collected revenue</h3></div><button class="text-link" data-admin-view="orders">Manage orders →</button></div><div class="admin-sales-grid"><article class="admin-stat"><span>ORDER REQUESTS</span><strong>${orderRows.length.toLocaleString('en-IN')}</strong><span class="admin-stat-note">All statuses</span></article><article class="admin-stat"><span>DELIVERED ORDERS</span><strong>${deliveredOrders.length.toLocaleString('en-IN')}</strong><span class="admin-stat-note">Marked delivered</span></article><article class="admin-stat admin-revenue-stat"><span>PRODUCT REVENUE</span><strong>${money(revenue)}</strong><span class="admin-stat-note">${paidOrders.length} paid order${paidOrders.length===1?'':'s'} · excludes tax and delivery</span></article><article class="admin-stat admin-revenue-stat"><span>TOTAL RECEIVED</span><strong>${money(grossCollected)}</strong><span class="admin-stat-note">Paid order totals including tax and delivery</span></article></div>${paidMissingQuote?`<p class="admin-stat-note">${paidMissingQuote} paid order${paidMissingQuote===1?' has':'s have'} no complete final quote and ${paidMissingQuote===1?'is':'are'} excluded from collected totals until reviewed.</p>`:''}</section>
    <div class="admin-stat-grid"><article class="admin-stat"><span>PENDING APPLICATIONS</span><strong>${apps.count||0}</strong><button class="text-link" data-admin-view="applications">Open review queue →</button></article><article class="admin-stat"><span>TECHNICIAN PROFILES</span><strong>${techs.count||0}</strong><button class="text-link" data-admin-view="technicians">Manage service team →</button></article><article class="admin-stat"><span>OPEN ORDERS</span><strong>${openOrders.length}</strong><button class="text-link" data-admin-view="orders">Fulfil orders →</button></article><article class="admin-stat"><span>ACTIVE REPAIR REQUESTS</span><strong>${openRepairs}</strong><span class="admin-stat-note">Across Hyderabad and Visakhapatnam</span></article></div>
    <section class="admin-panel"><div class="admin-panel-heading"><div><p class="admin-overline">PRIORITIZED OPERATIONS</p><h3>Control tower</h3><p class="summary-note">One action list for orders, repair response targets, visits, estimates and customer cases. The 24–48-hour technician contact/visit time is a target where service is available.</p></div><button class="text-link" data-admin-view="service">Repair operations →</button></div>${openRepairResult.error||estimateResult.error||supportDeadlineResult.error?`<div class="admin-notice is-error">Some alert data is unavailable: ${esc(openRepairResult.error?.message||estimateResult.error?.message||supportDeadlineResult.error?.message)}</div>`:`<div class="admin-stat-grid"><article class="admin-stat"><span>ORDERS AWAITING CONFIRMATION · 24H+</span><strong>${ordersAwaitingOver24h.length}</strong></article><article class="admin-stat"><span>REPAIRS OVER 48H</span><strong>${overdueRepairs.length}</strong></article><article class="admin-stat"><span>REPAIRS 24–48H OLD</span><strong>${dueRepairs.length}</strong></article><article class="admin-stat"><span>VISITS PAST DUE</span><strong>${overdueVisits.length}</strong></article><article class="admin-stat"><span>ESTIMATES PAST DEADLINE</span><strong>${overdueEstimates.length}</strong></article><article class="admin-stat"><span>SUPPORT REPLIES OVERDUE</span><strong>${overdueCases.length}</strong></article></div><div class="table-scroll"><table class="admin-table"><thead><tr><th>Priority</th><th>Reference</th><th>Context</th><th>Target / status</th><th>Open</th></tr></thead><tbody>${controlRows.map(row=>`<tr><td>${esc(row.priority)}</td><td>${esc(row.reference)}</td><td>${esc(row.context)}</td><td>${esc(row.target)}</td><td><button class="text-link" type="button" data-admin-open-record="${esc(row.view)}" data-record-id="${esc(row.recordId)}">Open →</button></td></tr>`).join('')||'<tr><td colspan="5">No orders, repair requests, estimates or cases need follow-up.</td></tr>'}</tbody></table></div>${controlRowsAll.length>30?'<p class="summary-note">Showing the 30 highest-priority items.</p>':''}`}</section>
    <section class="admin-panel"><div class="admin-panel-heading"><div><p class="admin-overline">PILOT HEALTH</p><h3>Operational reports</h3><p class="summary-note">Metrics use recorded order, visit, inventory, payout and customer feedback events. Repeat repair matching uses the same serial number and issue type.</p></div></div>${repairHistoryResult.error||ratingResult.error||visitMetricsResult.error||stockCountMetricsResult.error||repairPaymentMetricsResult.error||commissionAdjustmentsResult.error||commissionSettlementsResult.error||stockLocationsResult.error||technicianBasesResult.error?`<div class="admin-notice is-error">Some operational metrics could not be loaded: ${esc([repairHistoryResult, ratingResult, visitMetricsResult, stockCountMetricsResult, repairPaymentMetricsResult, commissionAdjustmentsResult, commissionSettlementsResult, stockLocationsResult, technicianBasesResult].find(result=>result.error)?.error?.message||'Please refresh to retry.')}</div>`:`<div class="admin-stat-grid"><article class="admin-stat"><span>ORDER CANCELLATION RATE</span><strong>${orderRows.length?`${(cancellations.length/orderRows.length*100).toFixed(1)}%`:'—'}</strong><span class="admin-stat-note">${cancellations.length} of ${orderRows.length} recorded orders</span></article><article class="admin-stat"><span>DELIVERY SUCCESS · CLOSED ORDERS</span><strong>${validOrderOutcomes.length?`${(deliveredOrders.length/validOrderOutcomes.length*100).toFixed(1)}%`:'—'}</strong><span class="admin-stat-note">Delivered ÷ delivered and cancelled</span></article><article class="admin-stat"><span>AVERAGE TIME TO CUSTOMER CONTACT / VISIT BOOKING</span><strong>${avgFirstResponse===null?'—':`${Math.round(avgFirstResponse)} min`}</strong><span class="admin-stat-note">${responseSamples.length} requests with recorded contact or visit booking</span></article><article class="admin-stat"><span>AVERAGE REPAIR TURNAROUND</span><strong>${avgRepairHours===null?'—':`${avgRepairHours.toFixed(1)} h`}</strong><span class="admin-stat-note">${completedSamples.length} completed jobs</span></article><article class="admin-stat"><span>FIRST-VISIT FIX · RECORDED</span><strong>${completedWithVisit.length?`${(firstVisitFixes/completedWithVisit.length*100).toFixed(1)}%`:'—'}</strong><span class="admin-stat-note">${firstVisitFixes} of ${completedWithVisit.length} completed jobs with visit records</span></article><article class="admin-stat"><span>REPEAT REPAIRS · 30 DAYS</span><strong>${serialJobs.length?`${(repeatJobs.size/serialJobs.length*100).toFixed(1)}%`:'—'}</strong><span class="admin-stat-note">${repeatJobs.size} repeats among ${serialJobs.length} completed jobs with serial numbers</span></article><article class="admin-stat"><span>STOCK COUNT MATCH RATE</span><strong>${stockMatchRate===null?'—':`${stockMatchRate.toFixed(1)}%`}</strong><span class="admin-stat-note">${stockAudits.filter(row=>Number(row.variance)===0).length} of ${stockAudits.length} count records matched</span></article><article class="admin-stat"><span>UNSETTLED TECH COMMISSION</span><strong>${money(commissionBalance)}</strong><span class="admin-stat-note">Recorded payments + adjustments − recorded payouts; technician rate 30%</span></article><article class="admin-stat"><span>AVERAGE REPAIR RATING</span><strong>${avgRating===null?'—':`${avgRating.toFixed(1)} / 5`}</strong><span class="admin-stat-note">${ratingResult.data?.length||0} customer ratings</span></article></div>`}</section>
    <section class="admin-panel"><div class="admin-panel-heading"><div><p class="admin-overline">CITY COMPARISON · ALL RECORDED HISTORY</p><h3>Operational performance by service area</h3><p class="summary-note">Revenue includes only paid orders with a complete quote. First-visit and repeat-repair rates use jobs with recorded visit or serial data; blank values mean there is not enough recorded data yet.</p></div><button class="button button-outline" id="download-area-report">Download area report CSV</button></div><div class="table-scroll"><table class="admin-table"><thead><tr><th>Area</th><th>Orders · delivered / cancelled</th><th>Collected</th><th>Repairs · open</th><th>Avg time to contact / visit booking</th><th>Avg turnaround</th><th>First-visit fix</th><th>Repeat within 30d</th><th>Rating</th><th>Stock count match</th><th>Commission due · provisional</th></tr></thead><tbody>${areaReport.map(row=>`<tr><td>${esc(row.area)}</td><td>${row.orders} · ${row.delivered} / ${row.cancelled}</td><td>${money(row.collected)}${row.paidMissing?`<small>${row.paidMissing} paid order${row.paidMissing===1?'':'s'} missing complete quote</small>`:''}</td><td>${row.repairs} · ${row.openRepairs}</td><td>${row.avgResponse===null?'—':`${Math.round(row.avgResponse)} min`}</td><td>${row.avgTurnaround===null?'—':`${row.avgTurnaround.toFixed(1)} h`}</td><td>${row.firstFixRate===null?'—':`${row.firstFixRate.toFixed(1)}%`}</td><td>${row.repeatRate===null?'—':`${row.repeatRate.toFixed(1)}%`}</td><td>${row.avgRating===null?'—':`${row.avgRating.toFixed(1)} / 5`}</td><td>${row.stockMatchRate===null?'—':`${row.stockMatchRate.toFixed(1)}%`}</td><td>${money(row.commissionDue)}</td></tr>`).join('')}</tbody></table></div></section>
    <section class="admin-panel"><div class="admin-panel-heading"><div><p class="admin-overline">ORDER ACTIVITY</p><h3>Recent order updates</h3><p class="summary-note">Latest 12 status and payment events. Open Orders & delivery for each order’s full timeline.</p></div><button class="text-link" data-admin-view="orders">View all orders →</button></div>${orderActivity}</section>
    <section class="admin-panel"><div class="admin-panel-heading"><div><p class="admin-overline">LATEST SERVICE ACTIVITY</p><h3>Recent repair requests</h3></div><button class="text-link" data-admin-view="service">View repair queue →</button></div>${jobs.data?.length?`<div class="table-scroll"><table class="admin-table"><thead><tr><th>Ticket</th><th>Laptop / issue</th><th>Base</th><th>Status</th><th>Received</th></tr></thead><tbody>${jobs.data.map(job=>`<tr><td>${esc(job.ticket_number)}</td><td>${esc(job.laptop_model)} · ${esc(job.issue_type)}</td><td>${esc(job.service_base)}</td><td><span class="status-pill">${esc(job.status.replaceAll('_',' '))}</span></td><td>${date(job.created_at)}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty-state">No repair requests yet.</div>'}</section>`;
  $('#refresh-admin-overview').addEventListener('click',()=>loadView('overview'));
  $('#download-area-report')?.addEventListener('click',()=>{
    const url=URL.createObjectURL(new Blob([`\uFEFF${areaReportCsv}`],{type:'text/csv;charset=utf-8'})),link=document.createElement('a');
    link.href=url;link.download=`hashtag-area-report-${new Date().toISOString().slice(0,10)}.csv`;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
}
async function renderOrders(content, focusId=null) {
  let query=supabase.from('orders').select('id,order_number,user_id,items,shipping_address,subtotal,confirmed_total,confirmed_tax,delivery_charge,payment_method,payment_status,paid_at,order_status,price_basis,customer_note,created_at,updated_at,archived_at').order('created_at',{ascending:false}).limit(200);
  query=showArchivedOrders?query.not('archived_at','is',null):query.is('archived_at',null);
  const {data:orders,error}=await query;
  if(error){content.innerHTML=`<div class="admin-notice is-error">Could not load orders: ${esc(error.message)}</div>`;return;}
  const orderRows=[...(orders||[])];
  if(focusId&&!orderRows.some(order=>order.id===focusId)){
    const {data:focusedOrder,error:focusError}=await supabase.from('orders').select('id,order_number,user_id,items,shipping_address,subtotal,confirmed_total,confirmed_tax,delivery_charge,payment_method,payment_status,paid_at,order_status,price_basis,customer_note,created_at,updated_at,archived_at').eq('id',focusId).maybeSingle();
    if(focusError){content.innerHTML=`<div class="admin-notice is-error">Could not open the selected order: ${esc(focusError.message)}</div>`;return;}
    if(focusedOrder)orderRows.push(focusedOrder);
  }
  const ids=orderRows.map(order=>order.id);
  const {data:events,error:eventError}=ids.length?await supabase.from('order_status_events').select('id,order_id,event_type,message,created_at').in('order_id',ids).order('created_at',{ascending:false}):{data:[],error:null};
  if(eventError){content.innerHTML=`<div class="admin-notice is-error">Could not load order history: ${esc(eventError.message)}</div>`;return;}
  const history=new Map();
  for(const event of events||[]){if(!history.has(event.order_id))history.set(event.order_id,[]);history.get(event.order_id).push(event);}
  const statuses=['received','confirmed','packed','out_for_delivery','delivered','cancelled'];
  const rows=orderRows.map(order=>{
    const address=order.shipping_address||{};
    const items=Array.isArray(order.items)?order.items:[];
    const terminal=['delivered','cancelled'].includes(order.order_status);
    const quoted=order.confirmed_total!=null&&order.confirmed_tax!=null&&order.delivery_charge!=null;
    const savedTaxRate=Number(order.confirmed_total)>0&&order.confirmed_tax!=null?(Number(order.confirmed_tax)/Number(order.confirmed_total)*100).toFixed(2):'';
    const taxDescription=order.confirmed_tax==null?'Not confirmed':`${money(order.confirmed_tax)}${savedTaxRate?` (${savedTaxRate}% of subtotal)`:''}`;
    return `<details class="admin-order-card" data-order-id="${esc(order.id)}"><summary><span><strong>${esc(order.order_number)}</strong><small>${esc(items.map(item=>item.name).join(', '))}</small></span><span class="status-pill">${esc(order.order_status.replaceAll('_',' '))}${order.archived_at?' · archived':''}</span><span>${date(order.created_at)}</span><span>${esc(address.city||'')} · ${esc(order.payment_method.replaceAll('_',' '))}</span><span class="order-expand-label">Details ＋</span></summary><div class="admin-order-detail"><div class="admin-order-facts"><div><span>CUSTOMER</span><strong>${esc(address.recipient_name||'—')}</strong><a href="tel:${esc(address.phone||'')}">${esc(address.phone||'—')}</a></div><div><span>DELIVERY</span><strong>${esc(address.address_line1||'')}${address.address_line2?`, ${esc(address.address_line2)}`:''}</strong><small>${esc(address.landmark||'')} · ${esc(address.city||'')}, ${esc(address.state||'')} ${esc(address.postal_code||'')}</small></div><div><span>PAYMENT</span><strong>${esc(order.payment_status)}${order.paid_at?` · ${date(order.paid_at)}`:''}</strong><small>Payment due at delivery; record as paid after collection.</small></div></div><h4>Order items</h4>${items.map(item=>`<div class="summary-row"><span>${esc(item.name)} · ${esc(item.configuration)} × ${Number(item.quantity)}</span><strong>${money(Number(item.unit_price_estimate)*Number(item.quantity))}</strong></div>`).join('')}<div class="summary-row"><span>Customer estimate (tax extra)</span><strong>${money(order.subtotal)}</strong></div><div class="summary-row"><span>Confirmed item subtotal (tax extra)</span><strong>${order.confirmed_total!=null?money(order.confirmed_total):'Not confirmed'}</strong></div><div class="summary-row"><span>Tax (calculated)</span><strong>${taxDescription}</strong></div><div class="summary-row"><span>Delivery charge</span><strong>${order.delivery_charge!=null?money(order.delivery_charge):'Not confirmed'}</strong></div><div class="summary-row total"><span>Final amount due</span><strong>${quoted?money(Number(order.confirmed_total)+Number(order.confirmed_tax)+Number(order.delivery_charge)):'Pending full quote'}</strong></div><form class="admin-order-update" data-order-update="${esc(order.id)}"><input type="hidden" name="address_label" value="${esc(address.label||'Home')}"><div class="field"><label for="order-status-${esc(order.id)}">Order status · shown to customer</label><select id="order-status-${esc(order.id)}" name="status" ${terminal||order.archived_at?'disabled':''}>${statuses.map(status=>`<option value="${status}" ${status===order.order_status?'selected':''}>${status.replaceAll('_',' ')}</option>`).join('')}</select></div><div class="field-row"><div class="field"><label for="order-total-${esc(order.id)}">Item subtotal before tax (₹)</label><input id="order-total-${esc(order.id)}" name="confirmed_total" type="number" min="0.01" step="0.01" value="${order.confirmed_total??''}" placeholder="Required for quote" ${order.archived_at?'disabled':''}></div><div class="field"><label for="order-tax-${esc(order.id)}">Tax rate (% of subtotal)</label><input id="order-tax-${esc(order.id)}" name="confirmed_tax_percent" type="number" min="0" max="100" step="0.01" inputmode="decimal" value="${savedTaxRate}" placeholder="0 if none" ${order.archived_at?'disabled':''}><small data-tax-preview>Tax to add (₹): enter subtotal and rate.</small></div><div class="field"><label for="order-delivery-${esc(order.id)}">Delivery charge (₹)</label><input id="order-delivery-${esc(order.id)}" name="delivery_charge" type="number" min="0" step="0.01" value="${order.delivery_charge??''}" placeholder="Required for quote" ${order.archived_at?'disabled':''}></div></div><div class="field-row"><div class="field"><label>Payment method</label><select name="payment_method" ${order.archived_at?'disabled':''}><option value="upi_on_delivery" ${order.payment_method==='upi_on_delivery'?'selected':''}>UPI on delivery</option><option value="cash_on_delivery" ${order.payment_method==='cash_on_delivery'?'selected':''}>Cash on delivery</option></select></div><div class="field"><label>Customer name</label><input name="recipient_name" minlength="2" required value="${esc(address.recipient_name||'')}" ${order.archived_at?'disabled':''}></div><div class="field"><label>Customer phone</label><input name="phone" pattern="[+0-9 ()-]{8,20}" required value="${esc(address.phone||'')}" ${order.archived_at?'disabled':''}></div></div><div class="field"><label>House / flat, building and street</label><input name="address_line1" minlength="5" required value="${esc(address.address_line1||'')}" ${order.archived_at?'disabled':''}></div><div class="field-row"><div class="field"><label>Area / locality</label><input name="address_line2" value="${esc(address.address_line2||'')}" ${order.archived_at?'disabled':''}></div><div class="field"><label>Landmark</label><input name="landmark" value="${esc(address.landmark||'')}" ${order.archived_at?'disabled':''}></div></div><div class="field-row"><div class="field"><label>City</label><select name="city" required ${order.archived_at?'disabled':''}><option value="Hyderabad" ${address.city==='Hyderabad'?'selected':''}>Hyderabad</option><option value="Visakhapatnam" ${address.city==='Visakhapatnam'?'selected':''}>Visakhapatnam</option></select></div><div class="field"><label>State</label><select name="state" required ${order.archived_at?'disabled':''}><option value="Telangana" ${address.state==='Telangana'?'selected':''}>Telangana</option><option value="Andhra Pradesh" ${address.state==='Andhra Pradesh'?'selected':''}>Andhra Pradesh</option></select></div><div class="field"><label>PIN code</label><input name="postal_code" pattern="[0-9]{6}" maxlength="6" required value="${esc(address.postal_code||'')}" ${order.archived_at?'disabled':''}></div></div><div class="field"><label>Customer note</label><textarea name="customer_note" maxlength="1200" ${order.archived_at?'disabled':''}>${esc(order.customer_note||'')}</textarea></div><label class="check-row"><input type="checkbox" name="mark_paid" ${order.payment_status==='paid'?'checked':''} ${terminal&&order.order_status!=='delivered'||order.archived_at?'disabled':''}><span>Payment collected at delivery</span></label><div class="button-row"><button class="button button-primary" type="submit" ${terminal||order.archived_at?'disabled':''}>Save status &amp; order update</button><button class="button button-outline" type="button" data-archive-order="${esc(order.id)}" data-restore="${order.archived_at?'true':'false'}">${order.archived_at?'Restore order':'Delete / archive order'}</button></div><p class="summary-note">Confirm stock and share the itemized final quote before packing. Deleting archives the order and preserves its timeline and financial record; it can be restored.</p></form><h4>Customer order timeline</h4>${history.get(order.id)?.length?`<ol class="admin-order-timeline">${history.get(order.id).map(event=>`<li><strong>${esc(event.message)}</strong><time>${date(event.created_at)}</time></li>`).join('')}</ol>`:'<p class="summary-note">No status updates recorded yet.</p>'}</div></details>`;
  }).join('');
  content.innerHTML=`<div class="admin-page-heading"><div><p class="eyebrow">FULFILMENT</p><h2>Orders & <em>delivery.</em></h2><p class="summary-note">Edit the order stage, quote, payment method, contact and delivery address. Confirm availability before packing. Delete archives an order so its history can be restored.</p></div><div class="button-row"><button class="button button-outline" data-toggle-archived>${showArchivedOrders?'Hide':'Show'} archived</button><button class="button button-outline" data-refresh-admin>Refresh</button></div></div><div class="admin-order-list">${rows||`<div class="empty-state">No ${showArchivedOrders?'archived':'active'} customer orders.</div>`}</div>`;
  $('[data-refresh-admin]').addEventListener('click',()=>loadView('orders'));
  $('[data-toggle-archived]').addEventListener('click',()=>{showArchivedOrders=!showArchivedOrders;loadView('orders')});
  $$('.admin-order-card[data-order-id]',content).forEach(card=>card.addEventListener('toggle',async()=>{if(!card.open||card.dataset.addressAuditDone)return;card.dataset.addressAuditDone='true';const {error:auditError}=await supabase.from('store_admin_audit').insert({actor_id:owner.id,action:'order_address_viewed',target_type:'order',target_id:card.dataset.orderId,details:{event:'admin expanded order and viewed customer delivery details'}});if(auditError)console.warn('Could not record order detail access:',auditError.message);}));
  $$('.admin-order-update',content).forEach(form=>{
    const totalInput=form.elements.namedItem('confirmed_total');
    const taxRateInput=form.elements.namedItem('confirmed_tax_percent');
    const preview=form.querySelector('[data-tax-preview]');
    const updateTaxPreview=()=>{
      const total=Number(totalInput.value),rate=Number(taxRateInput.value);
      preview.textContent=total>0&&taxRateInput.value!==''?`Tax to add (₹): ${money(Math.round((total*rate/100+Number.EPSILON)*100)/100)}`:'Enter the subtotal and tax rate (%) to calculate tax in rupees.';
    };
    totalInput.addEventListener('input',updateTaxPreview);
    taxRateInput.addEventListener('input',updateTaxPreview);
    updateTaxPreview();
  });
  $$('form[data-order-update]',content).forEach(form=>form.addEventListener('submit',async event=>{
    event.preventDefault();
    const button=form.querySelector('[type="submit"]');
    const data=new FormData(form);
    const rawTotal=String(data.get('confirmed_total')||'').trim();
    const rawTaxRate=String(data.get('confirmed_tax_percent')||'').trim();
    const rawDelivery=String(data.get('delivery_charge')||'').trim();
    const nextStatus=String(data.get('status')||'');
    const markPaid=Boolean(data.get('mark_paid'));
    const confirmedTax=rawTaxRate!==''&&rawTotal?Math.round((Number(rawTotal)*Number(rawTaxRate)/100+Number.EPSILON)*100)/100:null;
    if(['confirmed','packed','out_for_delivery','delivered'].includes(nextStatus)&&(!rawTotal||rawTaxRate===''||rawDelivery==='')){notice('Enter the item subtotal, tax rate (use 0 if none) and delivery charge before confirming or packing.',true);form.querySelector('[name="confirmed_total"]').focus();return;}
    if(markPaid&&nextStatus!=='delivered'){notice('Payment can only be recorded after the order is marked Delivered. Update the delivery stage first, then record the payment.',true);form.querySelector('[name="status"]').focus();return;}
    if(!form.reportValidity())return;
    const shippingAddress={recipient_name:String(data.get('recipient_name')||'').trim(),phone:String(data.get('phone')||'').trim(),address_line1:String(data.get('address_line1')||'').trim(),address_line2:String(data.get('address_line2')||'').trim(),landmark:String(data.get('landmark')||'').trim(),city:String(data.get('city')||''),state:String(data.get('state')||''),postal_code:String(data.get('postal_code')||'').trim(),label:String(data.get('address_label')||'Home')};
    button.disabled=true;button.textContent='Saving…';
    try {
      const {error:updateError}=await supabase.rpc('admin_update_order_details_v2',{
        p_order_id:form.dataset.orderUpdate,
        p_new_status:nextStatus,
        p_confirmed_total:rawTotal?Number(rawTotal):null,
        p_confirmed_tax:confirmedTax,
        p_delivery_charge:rawDelivery!==''?Number(rawDelivery):null,
        p_mark_paid:markPaid,
        p_payment_method:String(data.get('payment_method')),
        p_shipping_address:shippingAddress,
        p_customer_note:String(data.get('customer_note')||'').trim()
      });
      if(updateError){notice(`Order update failed: ${updateError.message}`,true);button.disabled=false;button.textContent='Save status & order update';return;}
    } catch (error) {
      console.error('Order update request failed',error);
      notice(`Could not confirm whether this update was saved: ${error?.message || 'Network request failed'}. Refresh the order before trying again.`,true);
      button.disabled=false;button.textContent='Save status & order update';
      return;
    }
    notice('Order update saved. The customer timeline is updated.');
    await loadView('orders');
  }));
}

async function renderProducts(content) {
  const {data,error}=await supabase.from('store_products').select('*').order('created_at',{ascending:false});
  if(error){content.innerHTML=`<div class="admin-notice is-error">Could not load product catalog: ${esc(error.message)}</div>`;return;}
  adminProductRows=data||[];
  const visibleRows=adminProductRows.filter(product=>showArchivedProducts?Boolean(product.archived_at):!product.archived_at);
  const cards=visibleRows.map(product=>{
    const image=product.image_path?supabase.storage.from('hashtag-product-images').getPublicUrl(product.image_path).data.publicUrl:'';
    const discount=Number(product.discount_percent||0),sale=Math.round(Number(product.price)*(1-discount/100)),saving=Number(product.price)-sale;
    const specEntries=Object.entries(product.specifications||{}).filter(([key,value])=>key!=='description'&&value);
    const specSummary=specEntries.slice(0,7).map(([key,value])=>`${key.replaceAll('_',' ')}: ${value}`).join(' · '),allSpecs=specEntries.map(([key,value])=>`${key.replaceAll('_',' ')}: ${value}`).join(' ');
    const search=`${product.name} ${product.title} ${product.category} ${product.use_case} ${allSpecs}`.toLowerCase();
    return `<article class="admin-product-card" data-admin-product data-category="${esc(product.category)}" data-archived="${Boolean(product.archived_at)}" data-search="${esc(search)}"><div class="admin-product-photo">${image?`<img src="${esc(image)}" alt="${esc(product.image_alt||product.name)}">`:'<span>HASHTAG</span>'}</div><div class="admin-product-copy"><div class="admin-product-title"><div><h3>${esc(product.name)}</h3><p>${esc(product.category)} · ${esc(product.title||product.use_case)}</p></div><span class="status-pill ${product.archived_at||!product.is_active?'is-inactive':''}">${product.archived_at?'Deleted':product.is_active?'Active':'Hidden'}</span></div><p class="admin-product-price"><strong>${money(sale)}</strong>${discount?` <del>${money(product.price)}</del><span class="discount-pill">${discount}% off · save ${money(saving)}</span>`:'<span>No discount</span>'}</p><p class="summary-note admin-product-spec-summary">${esc(specSummary||'No specifications saved yet.')}</p><div class="button-row"><button class="button button-outline" type="button" data-edit-product="${esc(product.id)}" ${product.archived_at?'disabled':''}>Edit product</button><button class="button button-outline" type="button" data-archive-product="${esc(product.id)}" data-restore="${product.archived_at?'true':'false'}">${product.archived_at?'Restore item':'Delete item'}</button></div></div></article>`;
  }).join('');
  const liveCount=adminProductRows.filter(product=>product.is_active&&!product.archived_at).length;
  const valuesFor=key=>[...new Set(adminProductRows.map(row=>row.specifications?.[key]||(key==='ports'?row.specifications?.notes:null)).filter(Boolean).map(String))].sort((a,b)=>a.localeCompare(b));
  const optionMarkup=values=>values.map(value=>`<option value="${esc(value)}">${esc(value)}</option>`).join('');
  const namedOptions=(key,fallback)=>optionMarkup([...new Set([...fallback,...adminProductRows.map(row=>row[key]).filter(Boolean)])]);
  const picker=(key,label,required)=>`<div class="field"><label>${esc(label)}</label><select name="${key}" data-spec-select="${key}" ${required?'required':''}><option value="">Choose ${esc(label.toLowerCase())}…</option>${optionMarkup(valuesFor(key))}<option value="__custom">Other (enter your own)…</option></select><input name="${key}_custom" data-spec-custom="${key}" type="text" maxlength="240" placeholder="Enter ${esc(label.toLowerCase())}" hidden></div>`;
  const featureOptions=()=>`<option value="" disabled>Select available features</option>${optionMarkup([...new Set(adminProductRows.flatMap(row=>Array.isArray(row.features)?row.features:[]))].sort((a,b)=>a.localeCompare(b)))}`;
  const accentOptions=()=>optionMarkup([...new Set(['#b9f66a',...adminProductRows.map(row=>row.accent).filter(Boolean)])]);  const productFormHtml = `<form id="admin-product-form">
  <div class="field-row"><div class="field"><label>Product name</label><input name="name" required minlength="2" maxlength="120" placeholder="#EVERYDAY-101"></div><div class="field"><label>Short title (optional)</label><input name="title" maxlength="180" placeholder="Made for everyday study"></div><div class="field"><label>Category</label><select name="category" required><option value="student">Student / Everyday</option><option value="professional">Working professional</option><option value="programming">Programming</option><option value="gaming">Gaming</option><option value="creator">Creator</option><option value="video">Video / Studio</option><option value="engineering">Engineering</option><option value="travel">Travel</option><option value="ai">Local AI</option><option value="convertible">Touch / Convertible</option></select></div></div>
  <div class="field-row"><div class="field"><label>Product type</label><select name="use_case" required>${namedOptions('use_case',['Everyday','Work','Programming','Gaming','Creator'])}</select></div><div class="field"><label>Badge</label><select name="badge" required>${namedOptions('badge',['HASHTAG','Everyday','Performance','Gaming'])}</select></div><div class="field"><label>Price before discount (₹, tax extra)</label><input name="price" type="number" min="1" step="1" required></div><div class="field"><label>Discount</label><select name="discount_percent" id="admin-product-discount" required><option value="5" selected>5% (default)</option><option value="0">No discount</option><option value="10">10%</option><option value="15">15%</option><option value="20">20%</option><option value="25">25%</option><option value="30">30%</option><option value="40">40%</option><option value="50">50%</option><option value="__custom">Custom percentage…</option></select><input name="discount_percent_custom" type="number" min="0" max="90" step="0.1" data-discount-custom hidden placeholder="0–90%"></div></div>
  <p class="discount-preview" id="admin-product-discount-preview">Enter a price to see the discounted price.</p>
  <div class="field-row">${picker('processor','Processor',true)}${picker('memory','RAM / memory',true)}${picker('storage','Storage',true)}${picker('display','Display',true)}${picker('graphics','Graphics',false)}</div>
  <details class="admin-extra-specs"><summary>More laptop options (optional)</summary><div class="field-row"><div class="field"><label>Graphics type</label><select name="graphics_type"><option value="integrated">Integrated graphics</option><option value="dedicated">Dedicated graphics</option></select></div>${picker('battery','Battery',false)}${picker('ports','Ports',false)}${picker('weight','Weight',false)}</div><div class="field-row">${picker('charging','Charging',false)}${picker('cooling','Cooling',false)}${picker('body','Body / hinge / spill resistance',false)}${picker('warranty','Warranty',false)}${picker('upgrade_limit','Upgrade limit',false)}</div><div class="field"><label>Accent colour</label><select name="accent">${accentOptions()}</select></div><div class="field"><label>Extra features (select any that apply)</label><select name="features" id="admin-product-features" multiple size="6">${featureOptions()}</select><small class="field-hint">Hold Ctrl (Windows) or Command (Mac) to select more than one.</small></div><div class="field"><label>Other features (optional, one per line)</label><textarea name="custom_features" placeholder="Add a feature not listed above"></textarea></div><div class="field"><label>Description (optional)</label><textarea name="description" maxlength="1600" placeholder="Short product description"></textarea></div></details>
  <details class="admin-extra-specs"><summary>Product photo (optional)</summary><div class="field-row"><div class="field"><label>Choose a photo (JPEG, PNG or WebP, up to 10MB)</label><input name="image" type="file" accept="image/jpeg,image/png,image/webp"><label>Photo description</label><input name="image_alt" maxlength="240" placeholder="Open laptop, front angle"></div><div class="field"><label>Photo preview</label><div id="admin-product-image-preview" class="admin-product-photo">Choose a product image.</div></div></div></details>
  <label class="check-row"><input type="checkbox" name="is_active" checked><span>Show in customer catalog</span></label><p class="form-message" id="admin-product-message" role="alert"></p><button class="button button-primary" id="admin-product-submit" type="submit">Add product to catalog</button>
</form>`;
  content.innerHTML=`<div class="admin-page-heading"><div><p class="eyebrow">STORE CATALOG</p><h2>Products & <em>pricing.</em></h2><p class="summary-note">Manage the same 100 guide products customers see, plus new items added here. Set a discount per product; the customer price and savings update across the site.</p></div><div class="button-row"><button class="button button-primary" type="button" id="admin-add-items">＋ Add items</button><button class="button button-outline" type="button" data-toggle-archived-products>${showArchivedProducts?'Show active items':'Show deleted items'}</button><button class="button button-outline" type="button" data-refresh-admin>Refresh</button></div></div><section class="flow-panel admin-product-editor" id="admin-product-editor" hidden><div class="dashboard-top"><div><p class="admin-overline">PRODUCT EDITOR</p><h3 id="admin-product-form-title">Add a product</h3></div><button class="button button-outline" type="button" id="admin-product-cancel">Close</button></div>${productFormHtml}</section><section class="flow-panel"><div class="dashboard-top"><div><h3>${showArchivedProducts?'Deleted products':'Customer products'}</h3><span>${visibleRows.length} shown · ${liveCount} active in catalog</span></div><div class="admin-product-filters"><input id="admin-product-search" type="search" placeholder="Find a product or specification" aria-label="Search products"><select id="admin-product-category" aria-label="Filter products by category"><option value="all">All categories</option><option value="student">Student / Everyday</option><option value="professional">Working professional</option><option value="programming">Programming</option><option value="gaming">Gaming</option><option value="creator">Creator</option><option value="video">Video / Studio</option><option value="engineering">Engineering</option><option value="travel">Travel</option><option value="ai">Local AI</option><option value="convertible">Touch / Convertible</option></select></div></div><div class="admin-product-list">${cards||`<div class="empty-state">${showArchivedProducts?'No deleted products.':'No customer products found.'}</div>`}</div><div class="empty-state" id="admin-product-no-match" hidden>No products match those filters.</div></section>`;
  $('[data-refresh-admin]').addEventListener('click',()=>loadView('products'));
  $('[data-toggle-archived-products]').addEventListener('click',()=>{showArchivedProducts=!showArchivedProducts;loadView('products')});
  const editor=$('#admin-product-editor'),form=$('#admin-product-form'),imageInput=form.elements.namedItem('image'),preview=$('#admin-product-image-preview'),message=$('#admin-product-message'),discountPreview=$('#admin-product-discount-preview');
  const resetForm=()=>{form.reset();delete form.dataset.productId;form.querySelectorAll('[data-spec-custom]').forEach(input=>{input.hidden=true;input.required=false;});form.elements.namedItem('discount_percent_custom').hidden=true;form.elements.namedItem('discount_percent_custom').required=false;$('#admin-product-form-title').textContent='Add a product';$('#admin-product-submit').textContent='Add product to catalog';$('#admin-product-cancel').hidden=false;preview.textContent='Choose a product image.';message.textContent='';discountPreview.textContent='Enter a price to see the discounted price.';};
  $('#admin-add-items').addEventListener('click',()=>{if(editor.hidden){resetForm();editor.hidden=false;$('#admin-product-form-title').textContent='Add items';$('#admin-product-editor').scrollIntoView({behavior:'smooth',block:'start'});}else editor.hidden=true;});
  $('#admin-product-cancel').addEventListener('click',()=>{editor.hidden=true;resetForm()});
  const discountSelect=form.elements.namedItem('discount_percent'),discountCustom=form.elements.namedItem('discount_percent_custom');
  const discountValue=()=>Number(discountSelect.value==='__custom'?discountCustom.value:discountSelect.value);
  const updateDiscountPreview=()=>{const raw=Number(form.elements.namedItem('price').value),pct=discountValue();if(raw>0&&Number.isFinite(pct)&&pct>=0&&pct<=90){const final=Math.round(raw*(1-pct/100));discountPreview.textContent=`Customer price: ${money(final)} · ${pct}% off · Save ${money(raw-final)} (tax extra).`;}else discountPreview.textContent='Choose a valid discount from 0% to 90%.';};
  form.elements.namedItem('price').addEventListener('input',updateDiscountPreview);
  discountSelect.addEventListener('change',()=>{const custom=discountSelect.value==='__custom';discountCustom.hidden=!custom;discountCustom.required=custom;updateDiscountPreview();});discountCustom.addEventListener('input',updateDiscountPreview);
  form.querySelectorAll('[data-spec-select]').forEach(select=>select.addEventListener('change',()=>{const custom=form.elements.namedItem(`${select.name}_custom`),isCustom=select.value==='__custom';custom.hidden=!isCustom;custom.required=isCustom&&select.required;}));
  imageInput.addEventListener('change',()=>{const file=imageInput.files?.[0];if(!file){preview.textContent='Choose a product image.';return;}if(!['image/jpeg','image/png','image/webp'].includes(file.type)){message.textContent='Choose a JPEG, PNG or WebP image.';return;}const url=URL.createObjectURL(file);preview.innerHTML=`<img src="${url}" alt="Product image preview">`;});
  const search=$('#admin-product-search'),category=$('#admin-product-category'),applyFilter=()=>{const query=search.value.trim().toLowerCase(),cat=category.value;let shown=0;$$('[data-admin-product]',content).forEach(card=>{const visible=(cat==='all'||card.dataset.category===cat)&&(!query||card.dataset.search.includes(query));card.hidden=!visible;if(visible)shown++;});$('#admin-product-no-match').hidden=shown>0;};
  search.addEventListener('input',applyFilter);category.addEventListener('change',applyFilter);
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(!form.reportValidity())return;
    const values=new FormData(form),button=$('#admin-product-submit'),editingId=form.dataset.productId||null;
    const price=Number(values.get('price')),discount=discountValue();
    if(!Number.isFinite(price)||price<=0||!Number.isFinite(discount)||discount<0||discount>90){message.textContent='Enter a price above zero and a discount between 0% and 90%.';return;}
    const file=values.get('image');if(file instanceof File&&file.size>10*1024*1024){message.textContent='Product photos must be 10MB or smaller.';return;}
    const old=editingId?adminProductRows.find(row=>row.id===editingId):null,id=editingId||crypto.randomUUID(),name=String(values.get('name')).trim(),slug=old?.slug||`${name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,140)||'hashtag-product'}-${id.slice(0,8)}`;
    const specValue=key=>{const value=String(values.get(key)||'').trim();return value==='__custom'?String(values.get(`${key}_custom`)||'').trim():value;};
    const specifications=Object.fromEntries(['processor','graphics','graphics_type','display','memory','storage','battery','charging','cooling','body','ports','weight','warranty','upgrade_limit','description'].map(key=>[key,specValue(key)]).filter(([,value])=>value));
    const features=[...new Set([...values.getAll('features').map(value=>String(value).trim()).filter(Boolean),...String(values.get('custom_features')||'').split(/\r?\n/).map(value=>value.trim()).filter(Boolean)])].slice(0,30);
    let imagePath=old?.image_path||null,uploadedPath=null;
    button.disabled=true;button.textContent=editingId?'Saving changes…':'Adding product…';message.textContent='';
    try{
      if(file instanceof File&&file.size){const ext={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[file.type];if(!ext)throw new Error('Choose a JPEG, PNG or WebP image.');uploadedPath=`products/${id}/${crypto.randomUUID()}.${ext}`;const upload=await supabase.storage.from('hashtag-product-images').upload(uploadedPath,file,{upsert:false,contentType:file.type});if(upload.error)throw upload.error;imagePath=uploadedPath;}
      const product={slug,catalog_key:old?.catalog_key||null,name,title:String(values.get('title')||'').trim(),use_case:String(values.get('use_case')||'Everyday').trim(),category:String(values.get('category')),badge:String(values.get('badge')||'HASHTAG').trim(),price,discount_percent:discount,compare_at_price:null,specifications,features,image_path:imagePath,image_alt:String(values.get('image_alt')||'').trim(),accent:String(values.get('accent')||'#b9f66a'),is_active:Boolean(values.get('is_active'))};
      const result=editingId?await supabase.from('store_products').update(product).eq('id',id).select('*').single():await supabase.from('store_products').insert({...product,created_by:owner.id}).select('*').single();
      if(result.error)throw result.error;
      const audit=await supabase.from('store_admin_audit').insert({actor_id:owner.id,action:editingId?'product_updated':'product_created',target_type:'product',target_id:id,details:{name:product.name,discount_percent:discount,is_active:product.is_active}});
      if(audit.error)console.warn('Product saved but audit entry failed',audit.error.message);
      if(old?.image_path&&uploadedPath&&old.image_path!==uploadedPath)await supabase.storage.from('hashtag-product-images').remove([old.image_path]);
      notice(`${name} ${editingId?'updated':'added'}${audit.error?' (audit entry could not be recorded)':''}.`);
      editor.hidden=true;resetForm();await window.__reloadStoreProducts?.();await loadView('products');
    }catch(error){if(uploadedPath)await supabase.storage.from('hashtag-product-images').remove([uploadedPath]);message.textContent=error.message||'Could not save this product. Check the fields and try again.';button.disabled=false;button.textContent=editingId?'Save product changes':'Add product to catalog';}
  });
}

async function renderApplications(content) {
  const {data,error}=await supabase.from('technician_applications').select('user_id,display_name,contact_phone,service_base,status,created_at,reviewed_at').order('created_at',{ascending:false});
  if(error){content.innerHTML=`<div class="admin-notice is-error">Could not load technician applications: ${esc(error.message)}</div>`;return;}
  const items=data||[];
  $('#admin-pending-badge').textContent=String(items.filter(item=>item.status==='pending').length);
  content.innerHTML=`<div class="admin-page-heading"><div><p class="eyebrow">STAFF ONBOARDING</p><h2>Technician <em>applications.</em></h2><p class="summary-note">Approval creates the protected technician profile. Rejected and pending accounts cannot open the technician workspace.</p></div><button class="button button-outline" data-refresh-admin>Refresh</button></div><div class="admin-filter-row"><label for="application-filter">Filter applications</label><select id="application-filter"><option value="all">All statuses</option><option value="pending">Pending review</option><option value="approved">Approved</option><option value="rejected">Rejected</option></select><span>${items.length} total</span></div><div class="admin-application-list" id="admin-application-list">${items.length?items.map(item=>`<article class="admin-application"><div class="admin-application-main"><div class="admin-application-title"><div><h3>${esc(item.display_name)}</h3><span class="status-pill ${item.status==='pending'?'is-pending':''}">${esc(item.status)}</span></div><small>Applied ${date(item.created_at)}</small></div><div class="admin-application-facts"><div><span>SERVICE BASE</span><strong>${esc(item.service_base)}</strong></div><div><span>CALL NUMBER</span><a href="tel:${esc(item.contact_phone)}">${esc(item.contact_phone)}</a></div><div><span>APPLICATION ID</span><code>${esc(item.user_id)}</code></div></div>${item.status==='pending'?`<div class="button-row"><button class="button button-primary" data-review-application="approved" data-user-id="${esc(item.user_id)}" data-person="${esc(item.display_name)}">Approve & activate</button><button class="button button-outline" data-review-application="rejected" data-user-id="${esc(item.user_id)}" data-person="${esc(item.display_name)}">Reject</button></div>`:`<p class="admin-reviewed-note">${item.status==='approved'?'Technician profile activated.':'Application rejected.'}${item.reviewed_at?` Reviewed ${date(item.reviewed_at)}.`:''}</p>`}</div></article>`).join(''):'<div class="empty-state">No technician applications have been submitted.</div>'}</div>`;
  $('#application-filter').addEventListener('change',event=>{$$('.admin-application').forEach(card=>card.hidden=event.target.value!=='all'&&!card.querySelector('.status-pill')?.textContent.includes(event.target.value));});
  $('[data-refresh-admin]').addEventListener('click',()=>loadView('applications'));
}

async function renderTechnicians(content) {
  const [technicianResult,adjustmentResult,settlementResult]=await Promise.all([
    supabase.from('technician_profiles').select('user_id,display_name,contact_phone,service_base,is_active,created_at').order('created_at',{ascending:false}),
    supabase.from('technician_commission_adjustments').select('id,technician_id,amount,reason,period_start,period_end,created_at').order('created_at',{ascending:false}).limit(500),
    supabase.from('technician_commission_settlements').select('id,technician_id,amount,note,period_start,period_end,paid_at').order('paid_at',{ascending:false}).limit(500)
  ]);
  if(technicianResult.error){content.innerHTML=`<div class="admin-notice is-error">Could not load technician profiles: ${esc(technicianResult.error.message)}</div>`;return;}
  const items=technicianResult.data||[],adjustments=adjustmentResult.data||[],settlements=settlementResult.data||[],today=new Date().toISOString().slice(0,10),monthStart=new Date(new Date().getFullYear(),new Date().getMonth(),1).toISOString().slice(0,10);
  content.innerHTML=`<div class="admin-page-heading"><div><p class="eyebrow">SERVICE TEAM</p><h2>Technician <em>directory.</em></h2><p class="summary-note">Manage access, adjustments and recorded commission payouts. Payouts are limited to recorded balances by the database.</p></div><button class="button button-outline" data-refresh-admin>Refresh</button></div>${adjustmentResult.error||settlementResult.error?`<div class="admin-notice is-error">Commission records could not load: ${esc(adjustmentResult.error?.message||settlementResult.error?.message)}</div>`:''}<div class="admin-panel">${items.length?`<div class="table-scroll"><table class="admin-table"><thead><tr><th>Technician</th><th>Phone</th><th>Service base</th><th>Access</th><th>Since</th><th>Actions</th></tr></thead><tbody>${items.map(item=>{const techAdjustments=adjustments.filter(row=>row.technician_id===item.user_id),techSettlements=settlements.filter(row=>row.technician_id===item.user_id);return `<tr><td>${esc(item.display_name)}<details class="commission-adjustment-details"><summary>Commission records · ${techAdjustments.length} adjustments · ${techSettlements.length} payouts</summary><div><h4>Adjustments</h4>${techAdjustments.map(row=>`<p><strong>${money(row.amount)}</strong> · ${esc(row.reason)}<br><small>${esc(row.period_start)} to ${esc(row.period_end)} · added ${date(row.created_at)}</small></p>`).join('')||'<p class="summary-note">No adjustments recorded.</p>'}<h4>Recorded payouts</h4>${techSettlements.map(row=>`<p><strong>${money(row.amount)}</strong> · ${esc(row.period_start)} to ${esc(row.period_end)}${row.note?` · ${esc(row.note)}`:''}<br><small>Paid ${date(row.paid_at)}</small></p>`).join('')||'<p class="summary-note">No payouts recorded.</p>'}<form data-commission-adjust="${esc(item.user_id)}" class="tech-inline-form"><h4>Add statement adjustment</h4><label>Adjustment (+ credit / − deduction)<input name="amount" type="number" step="0.01" min="-1000000" max="1000000" required></label><label>Reason<textarea name="reason" minlength="5" maxlength="1000" required></textarea></label><div class="field-row"><label>Period start<input name="period_start" type="date" value="${monthStart}" required></label><label>Period end<input name="period_end" type="date" value="${today}" required></label></div><button class="button button-outline" type="submit">Record adjustment</button><p class="form-message" role="status"></p></form><form data-commission-settlement="${esc(item.user_id)}" class="tech-inline-form"><h4>Record commission payout</h4><div class="field-row"><label>Period start<input name="period_start" type="date" value="${monthStart}" required></label><label>Period end<input name="period_end" type="date" value="${today}" required></label></div><label>Amount paid (₹)<input name="amount" type="number" min="0.01" step="0.01" required></label><label>Note / reference<input name="note" maxlength="1000"></label><button class="button button-outline" type="submit">Record payout</button><p class="form-message" role="status"></p></form></div></details></td><td>${item.contact_phone?`<a href="tel:${esc(item.contact_phone)}">${esc(item.contact_phone)}</a>`:'—'}</td><td>${esc(item.service_base)}</td><td><span class="status-pill ${item.is_active?'':'is-inactive'}">${item.is_active?'Active':'Suspended'}</span></td><td>${date(item.created_at)}</td><td><button class="button button-outline admin-small-button" data-toggle-technician data-user-id="${esc(item.user_id)}" data-active="${item.is_active}">${item.is_active?'Suspend':'Reactivate'}</button></td></tr>`;}).join('')}</tbody></table></div>`:'<div class="empty-state">No approved technicians yet.</div>'}</div>`;
  $('[data-refresh-admin]').addEventListener('click',()=>loadView('technicians'));
  $$('form[data-commission-adjust]',content).forEach(form=>form.addEventListener('submit',async event=>{event.preventDefault();if(!form.reportValidity())return;const d=new FormData(form),button=form.querySelector('[type=submit]'),message=form.querySelector('.form-message');button.disabled=true;button.textContent='Saving…';const {error}=await supabase.rpc('admin_create_technician_commission_adjustment',{p_technician_id:form.dataset.commissionAdjust,p_amount:Number(d.get('amount')),p_reason:String(d.get('reason')).trim(),p_period_start:String(d.get('period_start')),p_period_end:String(d.get('period_end'))});if(error){message.textContent=error.message;button.disabled=false;button.textContent='Record adjustment';return;}notice('Technician commission adjustment saved and audited.');await loadView('technicians');}));
  $$('form[data-commission-settlement]',content).forEach(form=>form.addEventListener('submit',async event=>{event.preventDefault();if(!form.reportValidity())return;const d=new FormData(form),button=form.querySelector('[type=submit]'),message=form.querySelector('.form-message');button.disabled=true;button.textContent='Saving…';const {error}=await supabase.rpc('admin_record_technician_settlement',{p_technician_id:form.dataset.commissionSettlement,p_period_start:String(d.get('period_start')),p_period_end:String(d.get('period_end')),p_amount:Number(d.get('amount')),p_note:String(d.get('note')||'').trim()});if(error){message.textContent=error.message;button.disabled=false;button.textContent='Record payout';return;}notice('Technician payout recorded and audited.');await loadView('technicians');}));
}

async function renderService(content, focusId=null) {
  const [requestResult,estimateResult,usageResult,inventoryResult,visitsResult,reservationResult]=await Promise.all([
    supabase.from('repair_requests').select('id,ticket_number,laptop_model,issue_type,service_base,status,postal_code,assigned_technician_id,created_at,accepted_at,visit_at,completed_at,completion_receipt_code,completion_note').order('created_at',{ascending:false}).limit(200),
    supabase.from('repair_estimates').select('id,repair_request_id,total_amount,status,decision_due_at,decision_reason,line_items').order('created_at',{ascending:false}).limit(500),
    supabase.from('repair_part_usage').select('repair_request_id,inventory_id,quantity,created_at').order('created_at',{ascending:false}).limit(1000),
    supabase.from('repair_parts_inventory').select('id,service_base,part_name,quantity,low_stock_threshold'),
    supabase.from('repair_visit_records').select('repair_request_id,outcome,note,visited_at').order('visited_at',{ascending:false}).limit(2000),
    supabase.from('repair_part_reservations').select('repair_request_id,inventory_id,part_name,reserved_quantity,used_quantity,status,created_at').order('created_at',{ascending:false}).limit(2000)
  ]);
  if(requestResult.error){content.innerHTML=`<div class="admin-notice is-error">Could not load repair requests: ${esc(requestResult.error.message)}</div>`;return;}
  const items=[...(requestResult.data||[])],estimates=[...(estimateResult.data||[])],usage=usageResult.data||[],visits=visitsResult.data||[],reservations=reservationResult.data||[],inventory=new Map((inventoryResult.data||[]).map(row=>[row.id,row]));
  if(focusId&&!items.some(job=>job.id===focusId)){
    const {data:focusedJob,error:focusError}=await supabase.from('repair_requests').select('id,ticket_number,laptop_model,issue_type,service_base,status,postal_code,assigned_technician_id,created_at,accepted_at,visit_at,completed_at,completion_receipt_code,completion_note').eq('id',focusId).maybeSingle();
    if(focusError){content.innerHTML=`<div class="admin-notice is-error">Could not open the selected repair: ${esc(focusError.message)}</div>`;return;}
    if(focusedJob){items.push(focusedJob);const {data:focusedEstimates}=await supabase.from('repair_estimates').select('id,repair_request_id,total_amount,status,decision_due_at,decision_reason,line_items').eq('repair_request_id',focusId).order('created_at',{ascending:false});estimates.push(...(focusedEstimates||[]));}
  }
  const due=items.filter(job=>!['completed','cancelled'].includes(job.status)&&Date.now()-new Date(job.created_at).getTime()>=24*3600000);
  const overdue=items.filter(job=>!['completed','cancelled'].includes(job.status)&&Date.now()-new Date(job.created_at).getTime()>=48*3600000);
  const cards=items.map(job=>{const estimate=estimates.find(row=>row.repair_request_id===job.id),used=usage.filter(row=>row.repair_request_id===job.id),jobVisits=visits.filter(row=>row.repair_request_id===job.id),jobReservations=reservations.filter(row=>row.repair_request_id===job.id),waiting=estimate?.status==='awaiting_customer',isOverdue=Date.now()-new Date(job.created_at).getTime()>=48*3600000&&!['completed','cancelled'].includes(job.status);return `<details class="admin-order-card" data-repair-id="${esc(job.id)}"><summary><span><strong>${esc(job.ticket_number)}</strong><small>${esc(job.laptop_model)} · ${esc(job.issue_type)} · ${esc(job.service_base)} · PIN ${esc(job.postal_code)}</small></span><span class="status-pill ${isOverdue?'sla-overdue':''}">${isOverdue?'OVER 48H · ':''}${esc(job.status.replaceAll('_',' '))}</span><span>${date(job.created_at)}</span><span>${estimate?`${esc(estimate.status.replaceAll('_',' '))} · ${money(estimate.total_amount)}`:'No estimate yet'}</span><span class="order-expand-label">Details ＋</span></summary><div class="admin-order-detail"><div class="admin-order-facts"><div><span>TECHNICIAN</span><strong>${job.assigned_technician_id?esc(job.assigned_technician_id.slice(0,8)):'Unassigned'}</strong><small>Full customer address stays restricted to the assigned technician.</small></div><div><span>VISIT</span><strong>${date(job.visit_at)}</strong><small>${Math.floor((Date.now()-new Date(job.created_at).getTime())/3600000)} hours since request${isOverdue?' · contact target overdue':due.includes(job)?' · approaching 48-hour contact target':''}</small></div><div><span>ESTIMATE</span><strong>${estimate?money(estimate.total_amount):'Not sent'}</strong><small>${waiting?`Customer decision due ${date(estimate.decision_due_at)}`:estimate?esc(estimate.status):'Waiting for technician inspection'}</small></div></div>${estimate?.line_items?.length?`<h4>Itemized estimate</h4>${estimate.line_items.map(line=>`<div class="summary-row"><span>${esc(line.description)}<small class="table-subline">${esc(line.reason||estimate.decision_reason||'')}</small></span><strong>${money(line.amount)}</strong></div>`).join('')}`:''}${job.completion_receipt_code?`<div class="notice"><strong>Service receipt · ${esc(job.completion_receipt_code)}</strong><br>${esc(job.completion_note||'Repair completed.')}</div>`:''}<h4>Visit outcomes · ${jobVisits.length}</h4>${jobVisits.length?`<ol class="repair-events">${jobVisits.map(visit=>`<li><time>${date(visit.visited_at)}</time><span>${esc(visit.outcome.replaceAll('_',' '))}${visit.note?` · ${esc(visit.note)}`:''}</span></li>`).join('')}</ol>`:'<p class="summary-note">No in-person visit recorded yet.</p>'}<h4>Part reservations · ${jobReservations.length}</h4>${jobReservations.length?jobReservations.map(row=>`<div class="summary-row ${row.status==='shortage'?'sla-overdue':''}"><span>${esc(row.part_name)} · ${esc(row.status)}<small class="table-subline">${row.status==='shortage'?'Stock shortage; technician must retry after stock is corrected.':`Reserved ${Number(row.reserved_quantity)} · used ${Number(row.used_quantity)}`}</small></span><strong>${Number(row.reserved_quantity)}</strong></div>`).join(''):'<p class="summary-note">No tracked parts tied to this estimate.</p>'}<h4>Parts recorded</h4>${used.length?used.map(part=>{const row=inventory.get(part.inventory_id);return `<div class="summary-row"><span>${esc(row?.part_name||'Inventory item')} · ${esc(job.service_base)}</span><strong>× ${Number(part.quantity)}</strong></div>`;}).join(''):'<p class="summary-note">No part usage recorded for this repair.</p>'}</div></details>`;}).join('');
  content.innerHTML=`<div class="admin-page-heading"><div><p class="eyebrow">CUSTOMER REPAIRS</p><h2>Repair <em>operations.</em></h2><p class="summary-note">Admin view shows request, assignment, PIN, estimate decisions, visit outcomes, parts reservations/shortages and usage. Only the assigned technician can access the complete customer address.</p></div><button class="button button-outline" data-refresh-admin>Refresh</button></div>${estimateResult.error||usageResult.error||inventoryResult.error||visitsResult.error||reservationResult.error?`<div class="admin-notice is-error">Some repair detail could not load: ${esc(estimateResult.error?.message||usageResult.error?.message||inventoryResult.error?.message||visitsResult.error?.message||reservationResult.error?.message)}</div>`:''}<div class="admin-stat-grid"><article class="admin-stat"><span>ACTIVE REPAIRS</span><strong>${items.filter(job=>!['completed','cancelled'].includes(job.status)).length}</strong></article><article class="admin-stat"><span>24H+ CONTACT FOLLOW-UP</span><strong>${due.length}</strong></article><article class="admin-stat"><span>48H+ OVERDUE</span><strong>${overdue.length}</strong></article><article class="admin-stat"><span>ESTIMATES AWAITING CUSTOMER</span><strong>${estimates.filter(row=>row.status==='awaiting_customer').length}</strong></article><article class="admin-stat"><span>PART SHORTAGES</span><strong>${reservations.filter(row=>row.status==='shortage').length}</strong></article></div><div class="admin-order-list">${cards||'<div class="empty-state">No repair requests yet.</div>'}</div>`;
  $('[data-refresh-admin]').addEventListener('click',()=>loadView('service'));
}

async function renderSupportCases(content, focusId=null) {
  const [casesResult,adminsResult]=await Promise.all([
    supabase.from('support_cases').select('id,case_number,customer_id,case_type,subject,description,order_id,repair_request_id,status,priority,assigned_admin_id,response_due_at,created_at,updated_at').order('response_due_at').limit(200),
    supabase.from('hashtag_admins').select('user_id,role')
  ]);
  if(casesResult.error){content.innerHTML=`<div class="admin-notice is-error">Could not load support cases: ${esc(casesResult.error.message)}</div>`;return;}
  const cases=[...(casesResult.data||[])];
  if(focusId&&!cases.some(item=>item.id===focusId)){
    const {data:focusedCase,error:focusError}=await supabase.from('support_cases').select('id,case_number,customer_id,case_type,subject,description,order_id,repair_request_id,status,priority,assigned_admin_id,response_due_at,created_at,updated_at').eq('id',focusId).maybeSingle();
    if(focusError){content.innerHTML=`<div class="admin-notice is-error">Could not open the selected support case: ${esc(focusError.message)}</div>`;return;}
    if(focusedCase)cases.push(focusedCase);
  }
  const ids=cases.map(item=>item.id);
  const [messagesResult,filesResult]=ids.length?await Promise.all([
    supabase.from('support_case_messages').select('id,case_id,author_role,body,created_at').in('case_id',ids).order('created_at'),
    supabase.from('support_case_attachments').select('id,case_id,object_path,caption,created_at').in('case_id',ids).order('created_at')
  ]):[{data:[],error:null},{data:[],error:null}];
  const files=filesResult.data||[];
  await Promise.all(files.map(async file=>{const {data,error}=await supabase.storage.from('support-evidence').createSignedUrl(file.object_path,300);file.url=data?.signedUrl||null;file.urlError=error?.message||null;}));
  content.innerHTML=`<div class="admin-page-heading"><div><p class="eyebrow">CUSTOMER CARE</p><h2>Support <em>inbox.</em></h2><p class="summary-note">First response target is 24 hours. Replies create in-app customer alerts; email delivery remains unavailable until a transactional provider is configured.</p></div><button class="button button-outline" data-refresh-admin>Refresh</button></div>${cases.length?cases.map(item=>{const overdue=new Date(item.response_due_at)<new Date()&&!['resolved','closed'].includes(item.status);return `<details class="admin-order-card support-case-card" data-support-case-id="${esc(item.id)}"><summary><span><strong>${esc(item.case_number)}</strong><small>${esc(item.subject)} · ${esc(item.case_type)}</small></span><span class="status-pill ${overdue?'sla-overdue':''}">${overdue?'OVERDUE · ':''}${esc(item.status.replaceAll('_',' '))}</span><span>${date(item.response_due_at)}</span><span>Customer ${esc(item.customer_id.slice(0,8))}</span><span class="order-expand-label">Details ＋</span></summary><div class="admin-order-detail"><div class="admin-order-facts"><div><span>CASE</span><strong>${esc(item.subject)}</strong><small>${esc(item.description)}</small></div><div><span>LINKED ORDER / REPAIR</span><strong>${item.order_id?`Order ${esc(item.order_id.slice(0,8))}`:'No linked order'}${item.repair_request_id?` · Repair ${esc(item.repair_request_id.slice(0,8))}`:''}</strong><small>Created ${date(item.created_at)}</small></div><div><span>RESPONSE DEADLINE</span><strong class="${overdue?'sla-overdue':''}">${date(item.response_due_at)}</strong><small>${item.assigned_admin_id?'Assigned':'Unassigned'}</small></div></div><div class="support-case-thread">${(messagesResult.data||[]).filter(row=>row.case_id===item.id).map(row=>`<div class="support-message ${row.author_role==='admin'?'from-admin':''}"><strong>${row.author_role==='admin'?'HASHTAG support':'Customer'}</strong><p>${esc(row.body)}</p><time>${date(row.created_at)}</time></div>`).join('')||`<div class="support-message"><strong>Customer</strong><p>${esc(item.description)}</p><time>${date(item.created_at)}</time></div>`}${files.filter(file=>file.case_id===item.id).map(file=>file.url?`<a class="text-link" target="_blank" rel="noopener noreferrer" href="${esc(file.url)}">${esc(file.caption||'View customer evidence')} ↗</a>`:`<p>${esc(file.caption||'Evidence attached')}</p>`).join('')}</div><form class="admin-case-update" data-admin-case="${esc(item.id)}"><div class="field-row"><label>Status<select name="status"><option value="open" ${item.status==='open'?'selected':''}>Open</option><option value="in_review" ${item.status==='in_review'?'selected':''}>In review</option><option value="waiting_customer" ${item.status==='waiting_customer'?'selected':''}>Waiting for customer</option><option value="resolved" ${item.status==='resolved'?'selected':''}>Resolved</option><option value="closed" ${item.status==='closed'?'selected':''}>Closed</option></select></label><label>Priority<select name="priority"><option value="normal" ${item.priority==='normal'?'selected':''}>Normal</option><option value="urgent" ${item.priority==='urgent'?'selected':''}>Urgent</option></select></label><label>Assign admin<select name="assigned_admin_id"><option value="">Unassigned</option>${(adminsResult.data||[]).map(admin=>`<option value="${esc(admin.user_id)}" ${item.assigned_admin_id===admin.user_id?'selected':''}>${esc(admin.role)} · ${esc(admin.user_id.slice(0,8))}</option>`).join('')}</select></label></div><label>Reply to customer<textarea name="reply" maxlength="3000" placeholder="Optional reply; saved to the case timeline"></textarea></label><button class="button button-primary" type="submit">Save case & reply</button><p class="form-message" role="status"></p></form></div></details>`}).join(''):'<div class="empty-state">No customer support cases yet.</div>'}`;
  const caseDetailWarnings=[adminsResult.error?`Admin assignment options could not load: ${adminsResult.error.message}`:'',messagesResult.error?`Case conversation could not load: ${messagesResult.error.message}`:'',filesResult.error?`Evidence records could not load: ${filesResult.error.message}`:'',...files.filter(file=>file.urlError).map(file=>`An evidence link could not load: ${file.urlError}`)].filter(Boolean);
  if(caseDetailWarnings.length){content.querySelector('.admin-page-heading')?.insertAdjacentHTML('afterend',`<div class="admin-notice is-error">Some support-case details are unavailable. ${caseDetailWarnings.map(esc).join(' · ')} Refresh to retry.</div>`);}
  if(adminsResult.error)content.querySelectorAll('select[name="assigned_admin_id"]').forEach(select=>{select.disabled=true;select.title='Assignment options failed to load; current assignment will be preserved.';});
  $('[data-refresh-admin]').addEventListener('click',()=>loadView('support'));
  $$('form[data-admin-case]',content).forEach(form=>form.addEventListener('submit',async event=>{
    event.preventDefault();const d=new FormData(form),button=form.querySelector('[type=submit]'),message=form.querySelector('.form-message'),caseId=form.dataset.adminCase,reply=String(d.get('reply')||'').trim();button.disabled=true;button.textContent='Saving…';
    const updatePayload={status:String(d.get('status')),priority:String(d.get('priority')),updated_at:new Date().toISOString()};
    if(!adminsResult.error)updatePayload.assigned_admin_id=String(d.get('assigned_admin_id')||'')||null;
    const {error:updateError}=await supabase.from('support_cases').update(updatePayload).eq('id',caseId);
    if(updateError){message.textContent=updateError.message;button.disabled=false;button.textContent='Save case & reply';return;}
    if(reply){const {error:replyError}=await supabase.from('support_case_messages').insert({case_id:caseId,author_id:owner.id,author_role:'admin',body:reply});if(replyError){notice(`Case status saved, but the reply failed: ${replyError.message}`,true);button.disabled=false;button.textContent='Save case & reply';return;}}
    notice('Support case saved. Customer in-app alerts have been updated.');await loadView('support');
  }));
}

async function renderCoverage(content) {
  const {data,error}=await supabase.from('delivery_pin_coverage').select('postal_code,city,state,delivery_enabled,estimated_days_min,estimated_days_max,internal_note,updated_at').order('city').order('postal_code');
  if(error){content.innerHTML=`<div class="admin-notice is-error">Could not load delivery PIN coverage: ${esc(error.message)}</div>`;return;}
  const rows=data||[];
  content.innerHTML=`<div class="admin-page-heading"><div><p class="eyebrow">FULFILMENT SETTINGS</p><h2>Delivery PIN <em>coverage.</em></h2><p class="summary-note">Only PIN codes entered here as active will pass the checker. This confirms area coverage only; staff still confirm stock, charge and final quote. Add only areas HASHTAG can actually serve.</p></div><button class="button button-outline" data-refresh-admin>Refresh</button></div><form id="coverage-pin-form" class="admin-panel"><h3>Add a serviceable PIN</h3><div class="field-row"><label>6-digit PIN<input name="postal_code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required></label><label>City<select name="city" required><option value="Hyderabad">Hyderabad</option><option value="Visakhapatnam">Visakhapatnam</option></select></label><label>State<select name="state" required><option value="Telangana">Telangana</option><option value="Andhra Pradesh">Andhra Pradesh</option></select></label><label>Minimum delivery days<input name="estimated_days_min" type="number" min="1" max="90"></label><label>Maximum delivery days<input name="estimated_days_max" type="number" min="1" max="90"></label></div><label>Internal note<input name="internal_note" maxlength="500" placeholder="Optional operations note"></label><button class="button button-primary" type="submit">Save coverage PIN</button><p class="form-message" role="status"></p></form><section class="admin-panel"><h3>Configured areas · ${rows.length}</h3>${rows.length?`<div class="table-scroll"><table class="admin-table"><thead><tr><th>PIN</th><th>City</th><th>Customer checker</th><th>Target</th><th>Note</th><th></th></tr></thead><tbody>${rows.map(row=>`<tr><td>${esc(row.postal_code)}</td><td>${esc(row.city)}, ${esc(row.state)}</td><td><span class="status-pill">${row.delivery_enabled?'Serviceable':'Disabled'}</span></td><td>${row.estimated_days_min?`${row.estimated_days_min}–${row.estimated_days_max||row.estimated_days_min} days`:'To be confirmed'}</td><td>${esc(row.internal_note||'—')}</td><td><button class="button button-outline admin-small-button" type="button" data-toggle-pin="${esc(row.postal_code)}" data-enabled="${row.delivery_enabled}">${row.delivery_enabled?'Disable':'Enable'}</button> <button class="button button-outline admin-small-button" type="button" data-delete-pin="${esc(row.postal_code)}">Remove</button></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty-state">No PIN codes have been verified yet. Until you add coverage, checkout tells customers HASHTAG must confirm manually.</div>'}</section>`;
  $('[data-refresh-admin]').addEventListener('click',()=>loadView('coverage'));
  $('#coverage-pin-form [name="city"]')?.addEventListener('change',event=>{
    const stateSelect=$('#coverage-pin-form [name="state"]');
    if(stateSelect)stateSelect.value=event.currentTarget.value==='Hyderabad'?'Telangana':'Andhra Pradesh';
  });
  $('#coverage-pin-form')?.addEventListener('submit',async event=>{
    event.preventDefault();const form=event.currentTarget;if(!form.reportValidity())return;const d=new FormData(form),button=form.querySelector('[type=submit]'),message=form.querySelector('.form-message');if((d.get('city')==='Hyderabad'&&d.get('state')!=='Telangana')||(d.get('city')==='Visakhapatnam'&&d.get('state')!=='Andhra Pradesh')){message.textContent='Choose the matching state for this city.';return;}button.disabled=true;button.textContent='Saving…';
    const {error:saveError}=await supabase.from('delivery_pin_coverage').upsert({postal_code:String(d.get('postal_code')).trim(),city:String(d.get('city')),state:String(d.get('state')),delivery_enabled:true,estimated_days_min:d.get('estimated_days_min')?Number(d.get('estimated_days_min')):null,estimated_days_max:d.get('estimated_days_max')?Number(d.get('estimated_days_max')):null,internal_note:String(d.get('internal_note')||'').trim(),updated_by:owner.id},{onConflict:'postal_code'});
    if(saveError){message.textContent=saveError.message;button.disabled=false;button.textContent='Save coverage PIN';return;}notice('Delivery PIN coverage saved.');await loadView('coverage');
  });
}

async function renderStockAndCapacity(content) {
  const [productsResult,stockResult,capacityResult,repairResult,countResult,capacityMetricsResult]=await Promise.all([
    supabase.from('store_products').select('id,catalog_key,name,is_active').eq('is_active',true).order('name'),
    supabase.from('store_product_stock').select('id,product_id,city,supplier_name,supplier_sku,quantity,low_stock_threshold,lead_time_days,verified,admin_note,updated_at').order('city'),
    supabase.from('service_base_capacity').select('service_base,accepting_repairs,max_open_requests,admin_note,updated_at').order('service_base'),
    supabase.from('repair_requests').select('service_base,status').not('status','in','("completed","cancelled")'),
    supabase.from('store_stock_counts').select('id,stock_id,expected_quantity,counted_quantity,variance,note,created_at').order('created_at',{ascending:false}).limit(300),
    supabase.rpc('admin_service_capacity_metrics')
  ]);
  const failure=[productsResult,stockResult,capacityResult,repairResult,countResult,capacityMetricsResult].find(x=>x.error);
  if(failure){content.innerHTML=`<div class="admin-notice is-error">Could not load stock and capacity controls: ${esc(failure.error.message)}</div><button class="button button-outline" data-retry-admin>Try again</button>`;return;}
  const products=productsResult.data||[],stock=stockResult.data||[],capacities=capacityResult.data||[],open=repairResult.data||[],counts=countResult.data||[],capacityMetrics=capacityMetricsResult.data||[];
  const productById=new Map(products.map(p=>[p.id,p]));
  const stockRows=stock.map(row=>{const product=productById.get(row.product_id),history=counts.filter(count=>count.stock_id===row.id).slice(0,5);return `<form class="admin-stock-row" data-stock-row="${esc(row.id)}"><strong>${esc(product?.name||'Archived / inactive product')}</strong><span>${esc(row.city)}</span><label>Supplier<input name="supplier_name" maxlength="160" value="${esc(row.supplier_name)}"></label><label>Supplier SKU<input name="supplier_sku" maxlength="100" value="${esc(row.supplier_sku)}"></label><label>Quantity<input name="quantity" type="number" min="0" step="1" value="${Number(row.quantity)}" required></label><label>Low stock at<input name="low_stock_threshold" type="number" min="0" step="1" value="${Number(row.low_stock_threshold)}" required></label><label>Lead days<input name="lead_time_days" type="number" min="0" max="365" value="${row.lead_time_days??''}"></label><label>Stock verified <input name="verified" type="checkbox" ${row.verified?'checked':''}></label><label>Operations note<input name="admin_note" maxlength="1000" value="${esc(row.admin_note)}"></label><button class="button button-outline" type="submit">Save stock</button><span class="status-pill ${row.verified?'':'alert-pill'}">${row.verified?'Verified':'Unverified'} · ${Number(row.quantity)<=Number(row.low_stock_threshold)?'Low stock':'Available'}</span></form><form class="admin-stock-count-form tech-inline-form" data-stock-count="${esc(row.id)}"><strong>Physical count</strong><label>Counted units<input name="counted_quantity" type="number" min="0" step="1" required></label><label>Reason / note<input name="note" maxlength="1000" placeholder="Optional; explain any difference"></label><button class="button button-outline" type="submit">Record count</button><p class="form-message" role="status"></p></form>${history.length?`<details class="stock-count-history"><summary>Recent stock counts · ${history.length}</summary>${history.map(count=>`<p>${esc(count.expected_quantity)} expected → ${esc(count.counted_quantity)} counted · variance ${Number(count.variance)>0?'+':''}${Number(count.variance)} · ${date(count.created_at)}${count.note?` · ${esc(count.note)}`:''}</p>`).join('')}</details>`:''}`;}).join('');
  content.innerHTML=`<div class="admin-page-heading"><div><p class="eyebrow">FULFILMENT CONTROLS</p><h2>Stock &amp; <em>supplier operations.</em></h2><p class="summary-note">Only verified stock with enough units for the full order allows an order to be confirmed. Supplier details and quantities must be maintained by HASHTAG staff; this screen does not imply supplier integration.</p></div><button class="button button-outline" data-refresh-admin>Refresh</button></div>
    <section class="admin-panel"><h3>Service-base capacity</h3><p class="summary-note">A full or paused base rejects new repair requests at the database. “Available now” counts active technicians whose saved weekday shift includes the current Hyderabad time. Contact response averages first recorded customer contacts or visit bookings from the last 30 days.</p><div class="support-grid">${['Hyderabad','Visakhapatnam'].map(city=>{const cap=capacities.find(x=>x.service_base===city)||{service_base:city,accepting_repairs:true,max_open_requests:100,admin_note:''};const metric=capacityMetrics.find(x=>x.service_base===city)||{};const count=open.filter(x=>x.service_base===city).length;return `<form class="admin-capacity-card" data-capacity="${esc(city)}"><h4>${esc(city)}</h4><div class="admin-stat-grid"><article class="admin-stat"><span>OPEN REQUESTS</span><strong>${Number(metric.open_requests??count)} / ${Number(cap.max_open_requests)}</strong></article><article class="admin-stat"><span>TECHNICIANS ACTIVE / NOW</span><strong>${Number(metric.active_technicians||0)} / ${Number(metric.available_technicians||0)}</strong></article><article class="admin-stat"><span>PARTS AVAILABLE</span><strong>${Number(metric.parts_available||0)} <small>of ${Number(metric.parts_on_hand||0)} on hand</small></strong></article><article class="admin-stat"><span>PARTS RESERVED / LOW ITEMS</span><strong>${Number(metric.parts_reserved||0)} / ${Number(metric.low_stock_items||0)}</strong></article><article class="admin-stat"><span>DELIVERY PIN CODES</span><strong>${Number(metric.enabled_delivery_pins||0)} enabled</strong></article><article class="admin-stat"><span>AVG TIME TO CONTACT / VISIT BOOKING · 30 DAYS</span><strong>${Number(metric.response_samples||0)?`${Number(metric.avg_first_response_hours).toFixed(1)} hours`:'No contact or visit records yet'}</strong><small>${Number(metric.response_samples||0)} contact / visit records in sample</small></article></div><label class="check-row"><input name="accepting_repairs" type="checkbox" ${cap.accepting_repairs?'checked':''}><span>Accept new repair requests</span></label><label>Maximum open requests<input name="max_open_requests" type="number" min="0" max="10000" value="${Number(cap.max_open_requests)}" required></label><label>Internal note<input name="admin_note" maxlength="500" value="${esc(cap.admin_note)}"></label><button class="button button-outline" type="submit">Save base capacity</button></form>`;}).join('')}</div></section>
    <section class="admin-panel"><h3>Product stock by launch city</h3><p class="summary-note">Add one inventory record per model and city. Set verified only after confirming the physical/on-hand supplier stock and lead time.</p><form class="admin-stock-row admin-stock-add" id="admin-stock-add"><label>Product<select name="product_id" required><option value="">Choose an active catalog model</option>${products.map(p=>`<option value="${esc(p.id)}">${esc(p.name)} · ${esc(p.catalog_key||'')}</option>`).join('')}</select></label><label>City<select name="city" required><option>Hyderabad</option><option>Visakhapatnam</option></select></label><label>Supplier<input name="supplier_name" maxlength="160"></label><label>Supplier SKU<input name="supplier_sku" maxlength="100"></label><label>Quantity<input name="quantity" type="number" min="0" value="0" required></label><label>Low stock at<input name="low_stock_threshold" type="number" min="0" value="1" required></label><label>Lead days<input name="lead_time_days" type="number" min="0" max="365"></label><label>Verified <input name="verified" type="checkbox"></label><label>Operations note<input name="admin_note" maxlength="1000"></label><button class="button button-primary" type="submit">Add stock record</button><p class="form-message" role="status"></p></form>${stock.length?`<div class="admin-stock-list">${stockRows}</div>`:'<div class="empty-state">No stock records yet. Add inventory for each real model and launch city before confirming any order.</div>'}</section>`;
  $('[data-refresh-admin]',content).addEventListener('click',()=>loadView('stock'));
  content.querySelectorAll('form[data-capacity]').forEach(form=>form.addEventListener('submit',async event=>{event.preventDefault();if(!form.reportValidity())return;const d=new FormData(form),button=form.querySelector('[type=submit]');button.disabled=true;const {error}=await supabase.from('service_base_capacity').upsert({service_base:form.dataset.capacity,accepting_repairs:d.has('accepting_repairs'),max_open_requests:Number(d.get('max_open_requests')),admin_note:String(d.get('admin_note')||'').trim(),updated_by:owner.id,updated_at:new Date().toISOString()},{onConflict:'service_base'});if(error){notice(`Could not save base capacity: ${error.message}`,true);button.disabled=false;return;}notice(`${form.dataset.capacity} capacity updated.`);await loadView('stock');}));
  const saveStock=async(form,productId,city)=>{const d=new FormData(form),button=form.querySelector('[type=submit]');button.disabled=true;const payload={product_id:productId,city,supplier_name:String(d.get('supplier_name')||'').trim(),supplier_sku:String(d.get('supplier_sku')||'').trim(),quantity:Number(d.get('quantity')),low_stock_threshold:Number(d.get('low_stock_threshold')),lead_time_days:d.get('lead_time_days')===''?null:Number(d.get('lead_time_days')),verified:d.has('verified'),verified_at:d.has('verified')?new Date().toISOString():null,admin_note:String(d.get('admin_note')||'').trim(),updated_by:owner.id,updated_at:new Date().toISOString()};const {error}=await supabase.from('store_product_stock').upsert(payload,{onConflict:'product_id,city'});if(error){notice(`Could not save stock: ${error.message}`,true);button.disabled=false;return;}notice('Supplier and stock record saved.');await loadView('stock');};
  $('#admin-stock-add',content)?.addEventListener('submit',async event=>{event.preventDefault();const f=event.currentTarget;if(!f.reportValidity())return;await saveStock(f,String(new FormData(f).get('product_id')),String(new FormData(f).get('city')));});
  content.querySelectorAll('form[data-stock-row]').forEach(form=>form.addEventListener('submit',async event=>{event.preventDefault();await saveStock(form,stock.find(x=>x.id===form.dataset.stockRow).product_id,stock.find(x=>x.id===form.dataset.stockRow).city);}));
  content.querySelectorAll('form[data-stock-count]').forEach(form=>form.addEventListener('submit',async event=>{event.preventDefault();if(!form.reportValidity())return;const d=new FormData(form),button=form.querySelector('[type=submit]'),message=form.querySelector('.form-message');button.disabled=true;button.textContent='Recording…';const {error}=await supabase.rpc('admin_record_stock_count',{p_stock_id:form.dataset.stockCount,p_counted_quantity:Number(d.get('counted_quantity')),p_note:String(d.get('note')||'').trim()});if(error){message.textContent=error.message;button.disabled=false;button.textContent='Record count';return;}notice('Physical stock count recorded. Stock was marked unverified until reviewed.');await loadView('stock');}));
}

async function renderAudit(content) {
  const [technicianResult,storeResult,operationsResult]=await Promise.all([
    supabase.from('admin_audit_log').select('id,admin_id,action,target_user_id,details,created_at').order('created_at',{ascending:false}).limit(100),
    supabase.from('store_admin_audit').select('id,actor_id,action,target_type,target_id,details,created_at').order('created_at',{ascending:false}).limit(100),
    supabase.from('operations_audit_log').select('id,actor_id,action,target_type,target_id,details,created_at').order('created_at',{ascending:false}).limit(150)
  ]);
  if(technicianResult.error&&storeResult.error&&operationsResult.error){content.innerHTML=`<div class="admin-notice is-error">Could not load activity log: ${esc(technicianResult.error.message)} · ${esc(storeResult.error.message)} · ${esc(operationsResult.error.message)}</div>`;return;}
  const rows=[...(technicianResult.data||[]).map(row=>({...row,source:'Technician access',target:row.target_user_id,description:row.details?.service_base||'—'})),...(storeResult.data||[]).map(row=>({...row,source:row.target_type==='product'?'Catalog':'Orders',target:row.target_id,description:Object.entries(row.details||{}).map(([key,value])=>`${key.replaceAll('_',' ')}: ${value}`).join(' · ')||'—'})),...(operationsResult.data||[]).map(row=>({...row,source:row.target_type,target:row.target_id,description:Object.entries(row.details||{}).map(([key,value])=>`${key.replaceAll('_',' ')}: ${value}`).join(' · ')||'—'}))].sort((a,b)=>new Date(b.created_at)-new Date(a.created_at)).slice(0,250);
  content.innerHTML=`<div class="admin-page-heading"><div><p class="eyebrow">ACCOUNTABILITY</p><h2>Admin <em>activity.</em></h2><p class="summary-note">Admin and operational events include order changes, service assignment/address access, repair status, catalog updates, stock and capacity edits.</p></div><button class="button button-outline" data-refresh-admin>Refresh</button></div><div class="admin-panel">${rows.length?`<div class="table-scroll"><table class="admin-table"><thead><tr><th>Area</th><th>Action</th><th>Target</th><th>Details</th><th>Time</th></tr></thead><tbody>${rows.map(row=>`<tr><td>${esc(row.source)}</td><td>${esc(row.action.replaceAll('_',' '))}</td><td><code>${esc(row.target)}</code></td><td>${esc(row.description)}</td><td>${date(row.created_at)}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty-state">No admin activity recorded yet.</div>'}</div>`;
  $('[data-refresh-admin]').addEventListener('click',()=>loadView('audit'));
}

function renderRoadmap(content) {
  const features=[
    ['ACTIVE','Orders, PIN coverage & quote','Orders persist across account sessions. Active PIN coverage is checked, stock must be verified before confirmation, stock is reserved at confirmation, and subtotal/tax-rate/delivery are itemized. Delivery routing and ETA integration still need a provider.'],
    ['P0','Real catalog & supplier data','The 100 guide combinations and draft prices are discovery examples. Replace them with supplier-verified models, specifications, photos, actual stock, warranty and final prices.'],
    ['ACTIVE','Repair workflow & service reports','Itemized estimates, customer approval, visit scheduling, recorded in-person visit outcomes, completion evidence/checklists, service receipt, repeat-repair tracking and customer status timeline are connected.'],
    ['ACTIVE','Technician work & commission','Queue locking, private assigned address, response timers, availability, parts usage, route planning, ratings, adjustments, payouts and downloadable statements are connected. Technician commission is 30% of recorded collections.'],
    ['P0','Payments, deposits & refunds','Online payment, refundable 20% deposit and automated refunds are not connected. COD/UPI at delivery is available as a requested method and is marked collected only after confirmation.'],
    ['ACTIVE','Stock and physical counts','Supplier and base quantities are manually maintained; physical counts keep a variance history and mark stock unverified until staff recheck it. No supplier-system integration is configured.'],
    ['P0','Email, support contacts & policies','In-app notifications and case tracking work. Transactional email and push providers, real support/grievance contacts, and final legally reviewed policy terms still need business setup.'],
    ['ACTIVE','Roles, audit & privacy','Customer, technician and admin access is role-checked; order, address access, service, stock, payout and catalog actions are audited.'],
    ['P0','Android distribution','The current deliverable is the responsive Vite website/PWA. No separately packaged Play Store Android client is configured in this repository.'],
  ];
  content.innerHTML=`<div class="admin-page-heading"><div><p class="eyebrow">OPERATING STATUS</p><h2>What’s ready and <em>what’s next.</em></h2><p class="summary-note">This is the current implementation status. Items marked P0 need real business information or a payment/provider connection before public laptop sales.</p></div></div><div class="admin-roadmap-grid">${features.map(([priority,title,description])=>`<article class="admin-roadmap-card"><span>${priority}</span><h3>${title}</h3><p>${description}</p></article>`).join('')}</div><div class="admin-notice">This workspace records orders, checks configured PIN coverage, reserves verified stock when an order is confirmed, and records COD/UPI collection only after delivery. It does not process online payments, collect the 20% deposit, issue refunds, or send email/push alerts until those providers and business processes are configured.</div>`;
}

export async function initAdminDashboard() {
  const root=$('#admin-content');
  if(!root)return;
  if(!isConfigured){root.innerHTML='<div class="empty-state">Admin sign-in is unavailable until HASHTAG Supabase is connected.</div>';return;}
  if(new URLSearchParams(location.search).get('recover')==='1'){
    const {data,error}=await withReadDeadline(supabase.auth.getSession(),'Admin sign-in');
    if(error||!data.session){renderSignIn('That reset link is invalid or expired. Request a new one below.');return;}
    renderPasswordRecovery();
    return;
  }
  renderSignIn();
  try {
    const {data,error}=await withReadDeadline(supabase.auth.getSession(),'Admin sign-in');
    if(error)throw error;
    if(!data.session)return;
    if(!await getAdmin(data.session.user)){
      await supabase.auth.signOut({scope:'local'});
      renderSignIn('This account is not authorized for the admin dashboard.');
      return;
    }
    owner=data.session.user;
    renderDashboard();
  } catch(error) {
    await supabase.auth.signOut({scope:'local'}).catch(()=>{});
    renderSignIn(`Could not verify admin access. ${error?.message||'Check your connection and retry.'}`);
  }
}
