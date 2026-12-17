import { supabase } from './supabase.js';
import { withReadDeadline } from './async-utils.js';

const $=(s,r=document)=>r.querySelector(s);
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=x=>'₹'+Number(x||0).toLocaleString('en-IN');
const days=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];

function downloadCsv(rows,filename){
  const quote=value=>`"${String(value??'').replaceAll('"','""')}"`;
  const blob=new Blob([`\uFEFF${rows.map(row=>row.map(quote).join(',')).join('\r\n')}`],{type:'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function renderVisitPlanner(assigned){
  const scheduled=(assigned||[]).filter(r=>r.visit_at&&!['cancelled','completed'].includes(r.status)).sort((a,b)=>new Date(a.visit_at)-new Date(b.visit_at));
  const groups=new Map();
  for(const request of scheduled){const key=new Date(request.visit_at).toLocaleDateString('en-CA');groups.set(key,[...(groups.get(key)||[]),request]);}
  const daily=[...groups.entries()].filter(([key])=>new Date(`${key}T23:59:59`)>new Date()).slice(0,7);
  const workload=$('#tech-workload'),routeList=$('#tech-route-list');
  if(!workload||!routeList)return;
  workload.innerHTML=daily.length?`<h3 class="workload-heading">Upcoming workload</h3>${daily.map(([key,jobs])=>`<div class="workload-row"><span>${esc(new Date(`${key}T12:00:00`).toLocaleDateString('en-IN',{weekday:'short',month:'short',day:'numeric'}))}</span><strong>${jobs.length} visit${jobs.length===1?'':'s'}</strong></div>`).join('')}`:'<p class="summary-note">No scheduled visits in your workload.</p>';
  routeList.innerHTML=daily.length?daily.map(([key,jobs])=>{const addresses=jobs.map(r=>`${r.address_line1}, ${r.address_line2||''}, ${r.city}, ${r.state} ${r.postal_code}`);const destination=addresses.at(-1);const waypoints=addresses.length>1?`&waypoints=${encodeURIComponent(addresses.slice(0,-1).join('|'))}`:'';return `<div class="dashboard-card route-day"><div class="ticket-meta"><strong>${esc(new Date(`${key}T12:00:00`).toLocaleDateString('en-IN',{dateStyle:'full'}))}</strong><time>${jobs.length} stop${jobs.length===1?'':'s'}</time></div>${jobs.map(r=>`<p>${esc(new Date(r.visit_at).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'}))} · ${esc(r.ticket_number)} · ${esc(r.laptop_model)} · ${esc(r.city)} ${esc(r.postal_code)}</p>`).join('')}<a class="text-link" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}${waypoints}">Plan this day’s stops in Google Maps ↗</a></div>`;}).join(''):'<p class="summary-note">No visits scheduled yet.</p>';
}

export function initTechnicianTools({root,profile,user}){
  const host=$('#tech-tools',root);if(!host)return;
  host.innerHTML=`<div class="account-layout"><section class="flow-panel"><h2>Availability & shift</h2><p class="summary-note">Set your usual working hours by day. Customer time preferences are suggestions; confirm the visit in the job.</p><div id="tech-availability" class="empty-state">Loading availability…</div></section><section class="flow-panel"><h2>Parts inventory · ${esc(profile.service_base)}</h2><div id="tech-inventory"></div></section><section class="flow-panel"><h2>Visit route planner</h2><p class="summary-note">Upcoming accepted visits are grouped by day. Opening a map shares those service addresses with Google Maps.</p><div id="tech-workload"></div><div id="tech-route-list"></div></section><section class="flow-panel"><h2>Customer ratings</h2><div id="tech-rating-list" class="empty-state">Loading ratings…</div></section><section class="flow-panel"><h2>Commission report</h2><p class="summary-note">Technician commission is 30% of recorded collections. Commission is added after a completed job’s collected payment is recorded.</p><div class="field-row"><label>From<input id="commission-period-start" type="date"></label><label>Through<input id="commission-period-end" type="date"></label></div><div id="commission-period-summary" class="notice">Loading commission statement…</div><p class="summary-note">Adjustments are itemized and have an admin-set reason and period. No adjustment means none have been recorded.</p><button class="button button-outline" id="tech-export-commission" type="button">Download period CSV</button><p id="commission-export-message" class="form-message" role="status"></p></section></div>`;

  let latestAssigned=[];
  const load=async(assigned=[])=>{
    latestAssigned=assigned;
    // The visit plan comes from the already-loaded, assigned jobs. Render it
    // immediately so a failure in a separate tools query cannot hide visits.
    renderVisitPlanner(assigned);
    let results;
    try { results=await withReadDeadline(Promise.all([
      supabase.from('technician_availability').select('weekday,starts_at,ends_at,is_available').eq('technician_id',user.id).order('weekday'),
      supabase.rpc('list_available_repair_parts'),
      supabase.from('repair_ratings').select('repair_request_id,stars,feedback,created_at').order('created_at',{ascending:false}),
      supabase.from('repair_payments').select('repair_request_id,receipt_code,amount,method,commission_amount,recorded_at').order('recorded_at',{ascending:false}),
      supabase.from('technician_commission_adjustments').select('amount,reason,period_start,period_end,created_at').eq('technician_id',user.id).order('created_at',{ascending:false}),
      supabase.from('technician_commission_settlements').select('amount,note,period_start,period_end,paid_at').eq('technician_id',user.id).order('paid_at',{ascending:false})
    ]),'Technician service tools'); } catch(loadError) {
      console.error('Technician tools failed to load',loadError);
      const message=`<p class="admin-notice is-error">These service tools could not load. Check your connection and retry.</p><button class="button button-outline" type="button" data-retry-tech-tools>Retry tools</button>`;
      $('#tech-availability').innerHTML=message;$('#tech-inventory').innerHTML=message;$('#tech-rating-list').innerHTML=message;$('#commission-period-summary').innerHTML=message;
      return;
    }
    const [av,inv,ratings,payments,adjustments,settlements]=results;
    host.querySelectorAll('.tech-tools-warning').forEach(node=>node.remove());
    const failures=[['Availability',av.error],['Inventory',inv.error],['Ratings',ratings.error],['Payments',payments.error],['Commission adjustments',adjustments.error],['Payout history',settlements.error]].filter(([,error])=>error);
    if(failures.length)host.insertAdjacentHTML('afterbegin',`<div class="notice tech-tools-warning">Some tools could not load: ${failures.map(([name,error])=>`${esc(name)} — ${esc(error.message)}`).join(' · ')} <button class="button button-outline" type="button" data-retry-tech-tools>Retry tools</button></div>`);
    const byDay=new Map((av.data||[]).map(x=>[x.weekday,x]));
    if(av.error)$('#tech-availability').innerHTML=`<p class="admin-notice is-error">Could not load availability: ${esc(av.error.message)}</p>`;
    else $('#tech-availability').innerHTML=`<form id="availability-form"><div class="availability-grid">${days.map((d,i)=>{const item=byDay.get(i);return `<div class="availability-row"><label><input type="checkbox" name="day_${i}" ${item?.is_available?'checked':''}> ${d}</label><input aria-label="${d} start" name="start_${i}" type="time" value="${esc((item?.starts_at||'09:00').slice(0,5))}"><span>to</span><input aria-label="${d} end" name="end_${i}" type="time" value="${esc((item?.ends_at||'18:00').slice(0,5))}"></div>`;}).join('')}</div><button class="button button-primary" type="submit">Save availability</button><p class="form-message" role="status"></p></form>`;
    if(inv.error)$('#tech-inventory').innerHTML=`<p class="admin-notice is-error">Could not load this base’s inventory: ${esc(inv.error.message)}</p>`;
    else $('#tech-inventory').innerHTML=`<form id="inventory-add-form" class="tech-inline-form"><h3>Add part</h3><div class="field-row"><label>SKU<input name="sku" maxlength="80" required></label><label>Part name<input name="part_name" maxlength="160" required></label></div><div class="field-row"><label>Quantity<input name="quantity" type="number" min="0" step="1" value="0" required></label><label>Low stock alert at<input name="low_stock_threshold" type="number" min="0" step="1" value="1" required></label></div><button class="button button-outline" type="submit">Add to base inventory</button><p class="form-message" role="status"></p></form><p class="summary-note">Available stock excludes parts reserved for customer-approved repairs.</p>${inv.data?.length?inv.data.map(item=>`<form class="inventory-item" data-inventory="${esc(item.id)}"><div><strong>${esc(item.part_name)}</strong><span class="inventory-sku">${esc(item.sku)}</span><span class="summary-note">${Number(item.available_quantity)} available · ${Number(item.quantity)} physically on hand</span>${Number(item.available_quantity)<=Number(item.low_stock_threshold)?'<span class="status-pill alert-pill">Low available stock</span>':''}</div><label>Qty on hand<input name="quantity" type="number" min="0" step="1" value="${Number(item.quantity)}"></label><label>Alert at<input name="low_stock_threshold" type="number" min="0" step="1" value="${Number(item.low_stock_threshold)}"></label><button class="button button-outline" type="submit">Update</button></form>`).join(''):'<p class="summary-note">No parts have been added at this service base.</p>'}`;
    const avg=ratings.data?.length?ratings.data.reduce((n,x)=>n+Number(x.stars),0)/ratings.data.length:null;
    $('#tech-rating-list').innerHTML=ratings.error?`<p class="admin-notice is-error">Could not load ratings: ${esc(ratings.error.message)}</p>`:ratings.data?.length?`<div class="notice">Average ${avg.toFixed(1)} / 5 · ${ratings.data.length} rating${ratings.data.length===1?'':'s'}</div>${ratings.data.map(r=>`<div class="dashboard-card"><strong>${'★'.repeat(r.stars)}${'☆'.repeat(5-r.stars)}</strong><p>${esc(r.feedback||'No written comment.')}</p><span class="summary-note">${esc(new Date(r.created_at).toLocaleDateString('en-IN'))}</span></div>`).join('')}`:'<p>No customer ratings yet.</p>';
    const renderCommissionSummary=()=>{const summary=$('#commission-period-summary');const commissionErrors=[payments.error,adjustments.error,settlements.error].filter(Boolean);if(commissionErrors.length){summary.innerHTML=`<p class="admin-notice is-error">Commission totals are unavailable because statement data could not be loaded: ${commissionErrors.map(error=>esc(error.message)).join(' · ')}</p><button class="button button-outline" type="button" data-retry-tech-tools>Retry statement</button>`;return;}const from=$('#commission-period-start')?.value,to=$('#commission-period-end')?.value;const inPeriod=value=>(!from||String(value).slice(0,10)>=from)&&(!to||String(value).slice(0,10)<=to),overlaps=a=>a.period_start<=(to||'9999-12-31')&&a.period_end>=(from||'0001-01-01');const collected=(payments.data||[]).filter(p=>assigned.some(r=>r.id===p.repair_request_id)&&inPeriod(p.recorded_at));const adjustmentRows=(adjustments.data||[]).filter(overlaps),paidRows=(settlements.data||[]).filter(overlaps);const gross=collected.reduce((n,p)=>n+Number(p.amount),0),commissionDue=collected.reduce((n,p)=>n+Number(p.commission_amount),0),adjustmentTotal=adjustmentRows.reduce((n,a)=>n+Number(a.amount),0),paidTotal=paidRows.reduce((n,p)=>n+Number(p.amount),0),balance=commissionDue+adjustmentTotal-paidTotal;summary.innerHTML=`<strong>${money(gross)}</strong> collected · <strong>${money(commissionDue)}</strong> 30% technician commission + <strong>${money(adjustmentTotal)}</strong> adjustments − <strong>${money(paidTotal)}</strong> recorded payouts = <strong>${money(balance)}</strong> balance<br><small>${collected.length} receipt${collected.length===1?'':'s'} · ${adjustmentRows.length} adjustment${adjustmentRows.length===1?'':'s'} · ${paidRows.length} payout${paidRows.length===1?'':'s'}</small>${adjustmentRows.length?`<h4>Adjustments</h4><ul>${adjustmentRows.map(a=>`<li>${money(a.amount)} · ${esc(a.reason)} · ${esc(a.period_start)} to ${esc(a.period_end)}</li>`).join('')}</ul>`:''}${paidRows.length?`<h4>Recorded payouts</h4><ul>${paidRows.map(p=>`<li>${money(p.amount)} · ${esc(p.period_start)} to ${esc(p.period_end)} · ${esc(new Date(p.paid_at).toLocaleDateString('en-IN'))}${p.note?` · ${esc(p.note)}`:''}</li>`).join('')}</ul>`:''}`;};
    $('#commission-period-start')?.addEventListener('change',renderCommissionSummary);$('#commission-period-end')?.addEventListener('change',renderCommissionSummary);renderCommissionSummary();
    host.querySelectorAll('form').forEach(form=>{if(form.dataset.bound)return;form.dataset.bound='true';form.addEventListener('submit',async ev=>{
      ev.preventDefault();const f=ev.currentTarget,d=new FormData(f),button=f.querySelector('button[type="submit"]');if(button)button.disabled=true;const feedback=f.querySelector('.form-message');if(feedback)feedback.textContent='Saving…';
      let error=null;
      try{
      if(f.id==='availability-form'){
        const rows=days.map((_,i)=>({technician_id:user.id,weekday:i,starts_at:d.get(`start_${i}`),ends_at:d.get(`end_${i}`),is_available:d.has(`day_${i}`)}));
        const result=await supabase.from('technician_availability').upsert(rows,{onConflict:'technician_id,weekday'});error=result.error;
      } else if(f.id==='inventory-add-form'){
        const result=await supabase.from('repair_parts_inventory').insert({service_base:profile.service_base,sku:String(d.get('sku')).trim(),part_name:String(d.get('part_name')).trim(),quantity:Number(d.get('quantity')),low_stock_threshold:Number(d.get('low_stock_threshold')),updated_by:user.id});error=result.error;
      } else if(f.matches('[data-inventory]')){
        const result=await supabase.from('repair_parts_inventory').update({quantity:Number(d.get('quantity')),low_stock_threshold:Number(d.get('low_stock_threshold')),updated_by:user.id,updated_at:new Date().toISOString()}).eq('id',f.dataset.inventory);error=result.error;
      }
      }catch(saveError){error={message:saveError?.message||'Could not reach HASHTAG. Check your connection and retry.'};}
      if(error){if(feedback)feedback.textContent=error.message;else window.alert(error.message);if(button)button.disabled=false;return;}
      if(f.id==='availability-form'){if(feedback)feedback.textContent='Availability saved.';if(button)button.disabled=false;window.dispatchEvent(new CustomEvent('hashtag:availability-saved'));}
      else await load(assigned);
    });});
  };
  host.addEventListener('click',async event=>{
    if(event.target.closest('[data-retry-tech-tools]')){await load(latestAssigned);return;}
    if(!event.target.closest('#tech-export-commission'))return;
    const message=$('#commission-export-message'),exportButton=event.target.closest('#tech-export-commission');exportButton.disabled=true;message.textContent='Preparing report…';
    try{
    const from=$('#commission-period-start')?.value||'',to=$('#commission-period-end')?.value||'';const inPeriod=value=>(!from||String(value).slice(0,10)>=from)&&(!to||String(value).slice(0,10)<=to);
    const rows=[['Entry','Ticket / period','Date','Reason / payment method','Amount (INR)','Rate','Commission / adjustment (INR)']];
    const {data,error}=await supabase.from('repair_payments').select('repair_request_id,receipt_code,amount,method,commission_amount,recorded_at').order('recorded_at',{ascending:false});
    if(error){message.textContent=error.message;return;}
    const filtered=(data||[]).filter(p=>inPeriod(p.recorded_at));const ids=[...new Set(filtered.map(p=>p.repair_request_id))];
    const {data:requests,error:requestError}=ids.length?await supabase.from('repair_requests').select('id,ticket_number').in('id',ids):{data:[],error:null};
    if(requestError){message.textContent=requestError.message;return;}
    const ticketById=new Map((requests||[]).map(r=>[r.id,r.ticket_number]));
    filtered.forEach(p=>{const rate=Number(p.amount)>0?Number(p.commission_amount)/Number(p.amount):0;rows.push([p.receipt_code,ticketById.get(p.repair_request_id)||'',new Date(p.recorded_at).toISOString(),p.method,p.amount,`${(rate*100).toFixed(2)}%`,p.commission_amount]);});
    const {data:adjustmentRows,error:adjustmentError}=await supabase.from('technician_commission_adjustments').select('amount,reason,period_start,period_end').eq('technician_id',user.id);
    if(adjustmentError){message.textContent=adjustmentError.message;return;}
    (adjustmentRows||[]).filter(a=>a.period_start<=(to||'9999-12-31')&&a.period_end>=(from||'0001-01-01')).forEach(a=>rows.push(['Commission adjustment',`${a.period_start} to ${a.period_end}`,a.period_end,a.reason,a.amount,'—',a.amount]));
    const {data:settlementRows,error:settlementError}=await supabase.from('technician_commission_settlements').select('amount,note,period_start,period_end,paid_at').eq('technician_id',user.id);
    if(settlementError){message.textContent=settlementError.message;return;}
    (settlementRows||[]).filter(a=>a.period_start<=(to||'9999-12-31')&&a.period_end>=(from||'0001-01-01')).forEach(a=>rows.push(['Commission payout',`${a.period_start} to ${a.period_end}`,new Date(a.paid_at).toISOString(),a.note,a.amount,'—',-Number(a.amount)]));
    downloadCsv(rows,`hashtag-commission-${new Date().toISOString().slice(0,10)}.csv`);message.textContent=`Exported ${rows.length-1} statement entries.`;
    }catch(exportError){message.textContent=exportError?.message||'Could not prepare the CSV. Check your connection and try again.';}
    finally{exportButton.disabled=false;}
  });
  return {load};
}
