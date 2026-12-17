import { isConfigured, supabase } from './supabase.js';
import { getAuthenticatedUser, withReadDeadline, withSessionRetry } from './async-utils.js';

const $ = (selector, root = document) => root.querySelector(selector);
const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
const localRead = (key, fallback = []) => { try { return JSON.parse(localStorage.getItem(`ht.${key}`)) ?? fallback; } catch { return fallback; } };
const money = (value) => '₹' + Number(value || 0).toLocaleString('en-IN');
const validServiceCity = (city, state) => (city === 'Hyderabad' && state === 'Telangana') || (city === 'Visakhapatnam' && state === 'Andhra Pradesh');
function reusableOrderAddress(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const address = Object.fromEntries(['recipient_name','phone','address_line1','address_line2','landmark','city','state','postal_code','label'].map(key => [key, String(value[key] || '').trim()]));
  if (!address.recipient_name || !address.phone || !address.address_line1 || !/^\d{6}$/.test(address.postal_code) || !validServiceCity(address.city, address.state)) return null;
  address.label ||= 'Home';
  return address;
}
const addressValue = value => String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
function sameDeliveryAddress(left, right) {
  return ['recipient_name','phone','address_line1','address_line2','landmark','city','state','postal_code'].every(key => addressValue(left?.[key]) === addressValue(right?.[key]));
}

function addressFields(address = {}, phone = '') {
  return `<div class="field-row"><div class="field"><label for="recipient-name">Full name</label><input id="recipient-name" name="recipient_name" required minlength="2" maxlength="120" autocomplete="name" value="${escapeHTML(address.recipient_name || '')}"></div><div class="field"><label for="contact-phone">Phone number</label><input id="contact-phone" name="phone" required inputmode="tel" autocomplete="tel" pattern="[+0-9 ()-]{8,20}" value="${escapeHTML(address.phone || phone)}"></div></div>
  <div class="field"><label for="address-line1">Flat, house no., building, street</label><input id="address-line1" name="address_line1" required minlength="5" maxlength="240" autocomplete="address-line1" value="${escapeHTML(address.address_line1 || '')}"></div>
  <div class="field-row"><div class="field"><label for="address-line2">Area / locality</label><input id="address-line2" name="address_line2" maxlength="240" autocomplete="address-line2" value="${escapeHTML(address.address_line2 || '')}"></div><div class="field"><label for="landmark">Landmark (optional)</label><input id="landmark" name="landmark" maxlength="160" value="${escapeHTML(address.landmark || '')}"></div></div>
  <div class="field-row"><div class="field"><label for="delivery-city">City</label><select id="delivery-city" name="city" required><option value="">Choose delivery city</option><option value="Hyderabad" ${address.city === 'Hyderabad' ? 'selected' : ''}>Hyderabad</option><option value="Visakhapatnam" ${address.city === 'Visakhapatnam' ? 'selected' : ''}>Visakhapatnam</option></select></div><div class="field"><label for="delivery-state">State</label><select id="delivery-state" name="state" required><option value="">Choose state</option><option value="Telangana" ${address.state === 'Telangana' ? 'selected' : ''}>Telangana</option><option value="Andhra Pradesh" ${address.state === 'Andhra Pradesh' ? 'selected' : ''}>Andhra Pradesh</option></select></div></div>
  <div class="field-row"><div class="field"><label for="postal-code">PIN code</label><input id="postal-code" name="postal_code" required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="postal-code" value="${escapeHTML(address.postal_code || '')}"></div><div class="field"><label for="address-label">Save address as</label><select id="address-label" name="label"><option ${address.label === 'Home' || !address.label ? 'selected' : ''}>Home</option><option ${address.label === 'Work' ? 'selected' : ''}>Work</option><option ${address.label === 'Other' ? 'selected' : ''}>Other</option></select></div></div>
  <label class="check-row"><input type="checkbox" name="is_default" ${address.is_default ? 'checked' : ''}><span>Make this my default delivery address</span></label>`;
}

function addressCard(address, selected = false, selectable = true) {
  const defaultBadge = !selectable && address.is_default ? ' <span class="status-pill">Default</span>' : '';
  const body = `<strong>${escapeHTML(address.recipient_name)}</strong> <span class="status-pill">${escapeHTML(address.label || 'Home')}</span>${defaultBadge}<p>${escapeHTML(address.address_line1)}${address.address_line2 ? `, ${escapeHTML(address.address_line2)}` : ''}${address.landmark ? `, near ${escapeHTML(address.landmark)}` : ''}<br>${escapeHTML(address.city)}, ${escapeHTML(address.state)} ${escapeHTML(address.postal_code)}<br>Phone: ${escapeHTML(address.phone)}</p>`;
  if (!selectable) {
    return `<div class="dashboard-card address-card">${body}<div class="address-card-actions"><button class="button button-outline admin-small-button" type="button" data-edit-address="${escapeHTML(address.id)}">Edit address</button><button class="remove-item" type="button" data-delete-address="${escapeHTML(address.id)}">Remove address</button></div></div>`;
  }
  return `<div class="dashboard-card address-card address-choice-card"><label class="address-choice"><input type="radio" name="saved_address" value="${escapeHTML(address.id)}" ${selected ? 'checked' : ''} required><span>${body}</span></label><button class="button button-outline admin-small-button address-edit-btn" type="button" data-edit-checkout-address="${escapeHTML(address.id)}">Edit</button></div>`;
}
function fillAddressForm(container, address = {}, fallbackPhone = '') {
  if (!container) return;
  const set = (name, val) => { const el = container.querySelector(`[name="${name}"]`); if (el) el.value = val ?? ''; };
  set('recipient_name', address.recipient_name || '');
  set('phone', address.phone || fallbackPhone || '');
  set('address_line1', address.address_line1 || '');
  set('address_line2', address.address_line2 || '');
  set('landmark', address.landmark || '');
  set('city', address.city || '');
  set('state', address.state || (address.city === 'Hyderabad' ? 'Telangana' : address.city === 'Visakhapatnam' ? 'Andhra Pradesh' : ''));
  set('postal_code', address.postal_code || '');
  set('label', address.label && ['Home', 'Work', 'Other'].includes(address.label) ? address.label : 'Home');
  const def = container.querySelector('[name="is_default"]');
  if (def) def.checked = Boolean(address.is_default);
}

export async function initCheckoutLive({ getCart, getCartItems, getCartStorageKey, write, initHeader }) {
  const root = $('#checkout-content');
  if (!root) return;
  const reloadCheckout = () => initCheckoutLive({ getCart, getCartItems, getCartStorageKey, write, initHeader }).catch(error => {
    root.innerHTML = `<div class="empty-state">Checkout could not refresh. ${escapeHTML(error?.message || 'Check your connection and retry.')}</div>`;
  });
  if (root.__checkoutStorageHandler) window.removeEventListener('storage', root.__checkoutStorageHandler);
  root.__checkoutStorageHandler = event => {
    if (event.key !== getCartStorageKey() || root.querySelector('.order-success')) return;
    if (root.querySelector('#live-order-form')) root.__syncCheckoutCart?.();
    else reloadCheckout();
  };
  window.addEventListener('storage', root.__checkoutStorageHandler);
  if (!root.__checkoutRemoveHandler) {
    root.__checkoutRemoveHandler = event => {
      const button = event.target.closest('[data-remove]');
      if (!button || !root.contains(button)) return;
      write('cart', getCartItems().filter(item => item.id !== button.dataset.remove));
      initHeader();
      reloadCheckout();
    };
    root.addEventListener('click', root.__checkoutRemoveHandler);
  }
  const cart = await getCart();
  const unavailable = cart.filter(item => !item.product);
  if (unavailable.length) {
    root.innerHTML = `<div class="empty-state"><h2>One item is unavailable</h2><p>This product is no longer active in the catalog. Remove it from your bag to continue.</p>${unavailable.map(item=>`<div class="summary-row"><span>Unavailable product</span><button class="button button-outline" type="button" data-remove-unavailable="${escapeHTML(item.id)}">Remove</button></div>`).join('')}<a class="button button-primary" href="/catalog.html">Browse laptops ↗</a></div>`;
    root.querySelectorAll('[data-remove-unavailable]').forEach(button=>button.addEventListener('click',()=>{write('cart',getCartItems().filter(item=>item.id!==button.dataset.removeUnavailable));initHeader();initCheckoutLive({getCart,getCartItems,getCartStorageKey,write,initHeader});}));
    return;
  }
  if (!cart.length) {
    root.innerHTML = `<div class="empty-state">Your bag is empty.<br>Choose a laptop to continue.<br><a class="button button-primary" href="/catalog.html">Browse laptops ↗</a></div>`;
    return;
  }
  if (!isConfigured) {
    root.innerHTML = `<div class="empty-state">Checkout needs the connected HASHTAG account service before an order can be stored.<br><a class="button button-primary" href="/signin.html">Sign in ↗</a></div>`;
    return;
  }
  const { user } = await getAuthenticatedUser(supabase, 'Customer sign-in');
  if (!user) {
    root.innerHTML = `<div class="empty-state"><h2>Sign in to place your order</h2><p>Your bag is saved in this browser. Sign in or create an account, then return to checkout.</p><a class="button button-primary" href="/signin.html?next=%2Fcheckout.html">Sign in ↗</a> <a class="button button-outline" href="/signup.html?next=%2Fcheckout.html">Create account</a></div>`;
    return;
  }
  let currentCart = cart;
  let subtotal = currentCart.reduce((total, item) => total + item.product.price * item.qty, 0);
  const { data: addresses, error } = await supabase.from('customer_addresses').select('*').order('is_default', { ascending: false }).order('created_at', { ascending: false });
  if (error) {
    root.innerHTML = `<div class="empty-state">We couldn’t load your saved addresses. ${escapeHTML(error.message)}<br>Refresh and try again.</div>`;
    return;
  }
  const {data:coverageRows,error:coverageError}=await supabase.from('delivery_pin_coverage').select('postal_code,city,state,estimated_days_min,estimated_days_max').eq('delivery_enabled',true);
  const contactPhone = user.user_metadata?.hashtag_contact_phone || '';
  const { data: previousOrder, error: previousOrderError } = await supabase.from('orders').select('shipping_address').is('archived_at',null).neq('order_status','cancelled').order('created_at',{ascending:false}).limit(1).maybeSingle();
  const previousAddressDraft = previousOrder?.shipping_address && typeof previousOrder.shipping_address === 'object' ? previousOrder.shipping_address : {};
  const previousOrderAddress = reusableOrderAddress(previousAddressDraft);
  let savedAddresses = [...(addresses || [])];
  const matchingSavedAddress = previousOrderAddress && savedAddresses.find(address => sameDeliveryAddress(address, previousOrderAddress));
  let previousAddressChoice = previousOrderAddress && !matchingSavedAddress ? { ...previousOrderAddress, id: '__previous_order_address', label: 'Previous order' } : null;
  let selectedAddressId = (matchingSavedAddress || previousAddressChoice || savedAddresses.find(address => address.is_default) || savedAddresses[0] || null)?.id || null;
  const hasSelectableAddress = savedAddresses.length > 0 || Boolean(previousAddressChoice);
  const previousAddressNotice = Object.keys(previousAddressDraft).length ? `<p class="summary-note">We’ve filled in the address used for your most recent order. Review or edit anything before placing this delivery.</p>` : '';
  const savedCheckedPin = (() => { try { const v = localStorage.getItem('ht.checkedPin') || ''; return /^\d{6}$/.test(v) ? v : ''; } catch { return ''; } })();
  const initialSelected = savedAddresses.find(a => a.id === selectedAddressId) || (selectedAddressId === '__previous_order_address' ? previousAddressChoice : null);
  const initialPin = initialSelected?.postal_code || previousAddressDraft.postal_code || savedCheckedPin || '';
  root.innerHTML = `<div id="checkout-cart-sync-notice" class="admin-notice is-error" role="status" hidden></div><div class="flow-grid"><section class="flow-panel"><div class="checkout-step"><span>01</span><div><b>Delivery address</b><p>Select, edit or add a delivery address.</p></div></div>
      <form id="live-order-form" novalidate>
        <div class="notice"><strong>Check your delivery PIN before ordering</strong><p>Coverage only confirms the area. HASHTAG still confirms stock, delivery charge and your final quote.</p></div>${previousOrderError?`<p class="admin-notice is-error">We couldn’t retrieve your previous order address: ${escapeHTML(previousOrderError.message)}. Choose a saved address or add one below.</p>`:''}<div class="field-row"><label for="coverage-pin">Delivery PIN code<input id="coverage-pin" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" value="${escapeHTML(initialPin)}" placeholder="6-digit PIN"></label><button class="button button-outline" id="check-delivery-pin" type="button">Check PIN</button></div><p id="coverage-result" class="form-message" role="status">${coverageError?`PIN coverage needs manual confirmation. ${escapeHTML(coverageError.message)}`:coverageRows?.length?'Check the PIN to continue.':'PIN list is being set up; HASHTAG will confirm coverage manually.'}</p>
        <div id="saved-addresses" class="account-list-stack"></div>
        <button class="button button-outline" id="show-address-form" type="button">＋ Add another address</button>
        <div id="new-address-panel" class="address-form-panel" ${hasSelectableAddress ? 'hidden' : ''}><h3 id="checkout-address-form-title">Delivery details</h3>${previousAddressNotice}${addressFields(previousAddressDraft, contactPhone)}<p id="checkout-address-message" class="form-message" role="status"></p><div class="button-row"><button class="button button-outline" id="save-checkout-address" type="button">Save address</button><button class="button button-outline" id="cancel-checkout-address" type="button" ${hasSelectableAddress ? '' : 'hidden'}>Cancel</button></div></div>
        <div class="checkout-step"><span>02</span><div><b>Payment on delivery</b><p>No online payment is taken at this stage.</p></div></div>
        <div class="field"><label for="payment-method">Choose payment method</label><select id="payment-method" name="payment_method" required><option value="upi_on_delivery">UPI when delivered</option><option value="cash_on_delivery">Cash when delivered</option></select></div>
        <div class="notice">This submits an order request to your HASHTAG account. Our team confirms stock, applicable tax, delivery charge and your final quote before dispatch. No online payment or 20% advance is collected here.</div>
        <p id="order-error" class="form-message" role="alert"></p>
        <button class="button button-primary flow-submit" type="submit" data-checkout-submit>Submit order request <span>↗</span></button>
      </form></section>
      <aside class="flow-panel"><h2>Order summary</h2><div id="checkout-cart-summary"></div></aside></div>`;
  const cartSignature = items => JSON.stringify(items.map(item => [item.id, item.qty]).sort(([a],[b]) => String(a).localeCompare(String(b))));
  const renderCartSummary = () => {
    const summary = $('#checkout-cart-summary', root);
    if (!summary) return;
    const unavailableItems = currentCart.filter(item => !item.product);
    summary.innerHTML = `${currentCart.map(item => item.product ? `<div class="dashboard-card cart-row"><div><h3>${escapeHTML(item.product.name)} · ${escapeHTML(item.product.title)}</h3><p>${escapeHTML(item.product.ram)} · ${escapeHTML(item.product.storage)} · Qty ${item.qty}</p></div><div class="cart-price">${money(item.product.price * item.qty)}<button class="remove-item" type="button" data-remove="${escapeHTML(item.id)}">Remove</button></div></div>` : `<div class="dashboard-card cart-row"><div><h3>Unavailable laptop</h3><p>This item is no longer in the active catalog.</p></div><button class="remove-item" type="button" data-remove="${escapeHTML(item.id)}">Remove</button></div>`).join('')}${currentCart.length ? `<div class="summary-row"><span>Estimated item subtotal</span><strong>${money(subtotal)}</strong></div><div class="summary-row"><span>Tax</span><strong>Confirmed in final quote</strong></div><div class="summary-row"><span>Delivery charge</span><strong>Confirmed after PIN check</strong></div><div class="summary-row total"><span>Final amount</span><strong>Pending confirmation</strong></div><p class="summary-note">The estimate excludes tax. This request is not a payment or stock reservation. The final amount will itemize tax and delivery before you confirm.</p>` : '<p class="summary-note">Your bag is empty. Add a laptop to continue.</p>'}`;
    const submit = $('[data-checkout-submit]', root);
    if (submit) submit.disabled = !currentCart.length || unavailableItems.length > 0;
  };
  const updateCheckoutCart = async () => {
    let latestCart;
    try { latestCart = await getCart(); }
    catch (cartError) {
      const notice = $('#checkout-cart-sync-notice', root);
      if (notice) { notice.hidden = false; notice.textContent = `Could not verify the latest bag contents: ${cartError?.message || 'Check your connection and retry.'}`; }
      return;
    }
    if (cartSignature(latestCart) === cartSignature(currentCart)) return;
    currentCart = latestCart;
    subtotal = currentCart.reduce((total, item) => total + (item.product ? item.product.price * item.qty : 0), 0);
    renderCartSummary();
    const notice = $('#checkout-cart-sync-notice', root);
    const unavailableItems = currentCart.filter(item => !item.product);
    if (notice) {
      notice.hidden = false;
      notice.textContent = !currentCart.length
        ? 'Your bag was emptied in another tab. Add a laptop before placing this order.'
        : unavailableItems.length
          ? 'Your bag changed in another tab and includes an unavailable item. Remove it before placing this order.'
          : 'Your bag changed in another tab. The order summary has been updated.';
    }
  };
  root.__syncCheckoutCart = () => updateCheckoutCart().catch(error => {
    const notice = $('#checkout-cart-sync-notice', root);
    if (notice) { notice.hidden = false; notice.textContent = `Could not sync your bag: ${error?.message || 'Check your connection and retry.'}`; }
  });
  renderCartSummary();
  let checkedCoverage=null;
  let persistedCheckoutAddress=null;
  let editingAddressId=null;
  const setCheckoutPanelVisible=(visible,{title='Delivery details',saveText='Save address',allowCancel=true}={})=>{
    const panel=$('#new-address-panel');
    if(!panel)return;
    panel.hidden=!visible;
    panel.querySelectorAll('input, select').forEach(control=>{control.disabled=!visible;});
    const titleNode=$('#checkout-address-form-title');if(titleNode)titleNode.textContent=title;
    const saveBtn=$('#save-checkout-address');if(saveBtn)saveBtn.textContent=saveText;
    const cancelBtn=$('#cancel-checkout-address');if(cancelBtn)cancelBtn.hidden=!allowCancel;
    const msg=$('#checkout-address-message');if(msg){msg.textContent='';msg.className='form-message';}
  };
  const selectedDeliveryLocation=()=>{
    const newAddressPanel=$('#new-address-panel');
    if(newAddressPanel&&!newAddressPanel.hidden){
      return Object.fromEntries(['city','state','postal_code'].map(key=>[key,String(newAddressPanel.querySelector(`[name="${key}"]`)?.value||'').trim()]));
    }
    const selectedId=$('#live-order-form [name="saved_address"]:checked')?.value;
    const address=selectedId==='__previous_order_address'?previousAddressChoice:savedAddresses.find(item=>item.id===selectedId);
    return address?{city:address.city,state:address.state,postal_code:address.postal_code}:null;
  };
  const renderSavedAddressChoices=()=>{
    const host=$('#saved-addresses');
    if(!host)return;
    const hasChoices=savedAddresses.length>0||Boolean(previousAddressChoice);
    host.innerHTML=hasChoices
      ? `${savedAddresses.map(address=>addressCard(address,address.id===selectedAddressId)).join('')}${previousAddressChoice?addressCard(previousAddressChoice,selectedAddressId===previousAddressChoice.id):''}`
      : `<p class="summary-note">Add a delivery address to continue. Orders are currently served in Hyderabad (Telangana) and Visakhapatnam / Andhra Pradesh PINs.</p>`;
    host.querySelectorAll('[name="saved_address"]').forEach(control=>control.addEventListener('change',()=>{
      selectedAddressId=control.value;
      const location=selectedDeliveryLocation();
      if($('#coverage-pin'))$('#coverage-pin').value=location?.postal_code||'';
      checkedCoverage=null;
      const result=$('#coverage-result');
      if(result){result.textContent='Check the selected address PIN before ordering.';result.className='form-message';}
    }));
    host.querySelectorAll('[data-edit-checkout-address]').forEach(button=>button.addEventListener('click',()=>{
      const id=button.dataset.editCheckoutAddress;
      const target=id==='__previous_order_address'?previousAddressChoice:savedAddresses.find(item=>item.id===id);
      if(!target)return;
      persistedCheckoutAddress=null;
      editingAddressId=id;
      setCheckoutPanelVisible(true,{title:'Edit delivery address',saveText:'Save address changes',allowCancel:true});
      fillAddressForm($('#new-address-panel'),target,contactPhone);
      if($('#coverage-pin'))$('#coverage-pin').value=target.postal_code||'';
      checkedCoverage=null;
      $('#new-address-panel')?.scrollIntoView({behavior:'smooth',block:'center'});
      $('#recipient-name')?.focus();
    }));
  };
  renderSavedAddressChoices();
  $('#show-address-form')?.addEventListener('click', () => {
    const panel = $('#new-address-panel');
    if (!panel.hidden && !editingAddressId) {
      setCheckoutPanelVisible(false);
      return;
    }
    persistedCheckoutAddress = null;
    editingAddressId = null;
    setCheckoutPanelVisible(true,{title:'New delivery address',saveText:'Save address',allowCancel:savedAddresses.length>0||Boolean(previousAddressChoice)});
    fillAddressForm(panel,{},contactPhone);
    panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
  $('#cancel-checkout-address')?.addEventListener('click',()=>{
    editingAddressId=null;
    setCheckoutPanelVisible(false);
    const location=selectedDeliveryLocation();
    if($('#coverage-pin'))$('#coverage-pin').value=location?.postal_code||'';
    checkedCoverage=null;
  });
  const savePanelAddress=async()=>{
    const form=$('#live-order-form'),panel=$('#new-address-panel'),msg=$('#checkout-address-message');
    if(!form||!panel||!form.reportValidity())return null;
    const formData=new FormData(form);
    const draft=Object.fromEntries(['recipient_name','phone','address_line1','address_line2','landmark','city','state','postal_code','label'].map(key=>[key,String(formData.get(key)||'').trim()]));
    draft.is_default=Boolean(formData.get('is_default'));
    if(!validServiceCity(draft.city,draft.state)){
      const text='Delivery is currently available only in Hyderabad (Telangana) and Visakhapatnam (Andhra Pradesh).';
      if(msg){msg.textContent=text;msg.className='form-message is-error';}
      return null;
    }
    if(draft.is_default){
      const {error:defaultError}=await supabase.from('customer_addresses').update({is_default:false}).eq('user_id',user.id);
      if(defaultError)throw defaultError;
      savedAddresses=savedAddresses.map(a=>({...a,is_default:false}));
    }
    const updateTargetId=editingAddressId&&editingAddressId!=='__previous_order_address'?editingAddressId:persistedCheckoutAddress?.id||null;
    const {data:saved,error:addressError}=updateTargetId
      ? await supabase.from('customer_addresses').update({...draft,user_id:user.id}).eq('id',updateTargetId).eq('user_id',user.id).select().single()
      : await supabase.from('customer_addresses').insert({...draft,user_id:user.id}).select().single();
    if(addressError)throw addressError;
    const idx=savedAddresses.findIndex(item=>item.id===saved.id);
    if(idx>=0)savedAddresses[idx]=saved;else savedAddresses=[saved,...savedAddresses];
    if(editingAddressId==='__previous_order_address')previousAddressChoice=null;
    selectedAddressId=saved.id;
    persistedCheckoutAddress=saved;
    editingAddressId=null;
    return saved;
  };
  $('#save-checkout-address')?.addEventListener('click',async event=>{
    const button=event.currentTarget,msg=$('#checkout-address-message');
    button.disabled=true;button.textContent='Saving…';
    try{
      const saved=await savePanelAddress();
      if(!saved){button.disabled=false;button.textContent=editingAddressId?'Save address changes':'Save address';return;}
      renderSavedAddressChoices();
      setCheckoutPanelVisible(false);
      if($('#coverage-pin'))$('#coverage-pin').value=saved.postal_code||'';
      checkedCoverage=null;
      const result=$('#coverage-result');
      if(result){result.textContent='Address updated. Check the PIN before submitting your order.';result.className='form-message is-success';}
    }catch(err){
      if(msg){msg.textContent=err?.message||'Could not save address. Please retry.';msg.className='form-message is-error';}
    }finally{
      button.disabled=false;
      button.textContent=editingAddressId?'Save address changes':'Save address';
    }
  });
  setCheckoutPanelVisible(!hasSelectableAddress,{title:'Delivery details',saveText:'Save address',allowCancel:false});
  const checkCoverage=pin=>{
    const normalized=String(pin||'').trim(),result=$('#coverage-result'),location=selectedDeliveryLocation();checkedCoverage=null;
    if(!/^\d{6}$/.test(normalized)){result.textContent='Enter a valid 6-digit PIN code.';result.className='form-message is-error';return false;}
    if(location?.postal_code&&normalized!==location.postal_code){result.textContent='Check the same PIN code that appears in your selected delivery address.';result.className='form-message is-error';return false;}
    if(coverageError||!coverageRows?.length){checkedCoverage={postal_code:normalized,city:location?.city||'',state:location?.state||''};result.textContent='PIN format is valid; service coverage still needs manual confirmation. Stock, delivery charge and final quote also need HASHTAG confirmation.';result.className='form-message';return true;}
    const match=coverageRows.find(row=>row.postal_code===normalized);
    if(!match){result.textContent='This PIN is not listed as serviceable yet, so checkout cannot accept it. Contact HASHTAG to request a coverage check.';result.className='form-message is-error';return false;}
    if(location?.city&&(location.city!==match.city||location.state!==match.state)){result.textContent=`PIN ${normalized} is listed for ${match.city}, ${match.state}, but the delivery address is ${location.city}, ${location.state}. Correct the address or PIN.`;result.className='form-message is-error';return false;}
    checkedCoverage={postal_code:normalized,city:location?.city||match.city,state:location?.state||match.state};const eta=match.estimated_days_min?` Estimated delivery: ${match.estimated_days_min}${match.estimated_days_max&&match.estimated_days_max!==match.estimated_days_min?`–${match.estimated_days_max}`:''} days.`:'';
    result.textContent=`${match.city}, ${match.state} is listed as serviceable.${eta} Stock, delivery charge and final quote still need confirmation.`;result.className='form-message is-success';return true;
  };
  $('#check-delivery-pin')?.addEventListener('click',()=>checkCoverage($('#coverage-pin')?.value));
  $('#coverage-pin')?.addEventListener('input',()=>{checkedCoverage=null;});
  $('#postal-code')?.addEventListener('input',event=>{const coveragePin=$('#coverage-pin');if(coveragePin)coveragePin.value=event.currentTarget.value;checkedCoverage=null;});
  $('#new-address-panel')?.querySelectorAll('[name="city"],[name="state"]').forEach(control=>control.addEventListener('change',event=>{
    if(event.currentTarget.name==='city'){const stateSelect=$('#new-address-panel [name="state"]');if(stateSelect)stateSelect.value=event.currentTarget.value==='Hyderabad'?'Telangana':event.currentTarget.value==='Visakhapatnam'?'Andhra Pradesh':'';}
    checkedCoverage=null;
  }));
  $('#saved-addresses')?.querySelectorAll('[name="saved_address"]').forEach(()=>{});
  $('#live-order-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const errorNode = $('#order-error');
    const button = form.querySelector('[type="submit"]');
    const newAddressPanel = $('#new-address-panel');
    let address = null;
    let latestCart;
    try { latestCart = await getCart(); }
    catch (cartError) { errorNode.textContent = `Could not verify the latest bag contents: ${cartError?.message || 'Check your connection and retry.'}`; return; }
    if (cartSignature(latestCart) !== cartSignature(currentCart)) {
      await updateCheckoutCart();
      errorNode.textContent = 'Your bag changed in another tab. Review the updated order summary, then submit again.';
      return;
    }
    if (!currentCart.length || currentCart.some(item => !item.product)) {
      errorNode.textContent = 'Your bag must contain available laptops before you can submit this order.';
      return;
    }
    if (!newAddressPanel.hidden) {
      const draft = Object.fromEntries(['recipient_name','phone','address_line1','address_line2','landmark','city','state','postal_code','label'].map((key) => [key, String(formData.get(key) || '').trim()]));
      draft.is_default = Boolean(formData.get('is_default'));
      if (!form.reportValidity()) return;
      if (!validServiceCity(draft.city, draft.state)) {
        errorNode.textContent = 'Delivery is currently available only in Hyderabad (Telangana) and Visakhapatnam (Andhra Pradesh).';
        return;
      }
      address = draft;
    } else {
      const selectedId = formData.get('saved_address');
      address = selectedId === '__previous_order_address'
        ? previousAddressChoice
        : savedAddresses.find((item) => item.id === selectedId);
      if (!address) { errorNode.textContent = 'Choose or add a delivery address first.'; return; }
    }
    if (!validServiceCity(address.city, address.state)) { errorNode.textContent = 'Delivery is currently available only in Hyderabad and Visakhapatnam.'; return; }
    const coveragePin=$('#coverage-pin')?.value||address.postal_code;
    if(coveragePin!==address.postal_code){errorNode.textContent='The PIN check must match the delivery address. Check the address PIN before submitting.';$('#coverage-pin')?.focus();return;}
    const currentCoverage={postal_code:address.postal_code,city:address.city,state:address.state};
    if(!checkedCoverage||checkedCoverage.postal_code!==currentCoverage.postal_code||checkedCoverage.city!==currentCoverage.city||checkedCoverage.state!==currentCoverage.state){if(!checkCoverage(address.postal_code))return;}
    button.disabled = true;
    button.textContent = 'Submitting your order…';
    errorNode.textContent = '';
    try {
      if (newAddressPanel && !newAddressPanel.hidden) {
        address = await savePanelAddress();
      }
      const orderItems = currentCart.map((item) => ({ product_id: item.id, name: item.product.name, configuration: `${item.product.ram} · ${item.product.storage} · ${item.product.cpu} · ${item.product.gpu}`, unit_price_estimate: item.product.price, quantity: item.qty }));
      const { data: order, error: orderError } = await supabase.from('orders').insert({
        user_id: user.id,
        items: orderItems,
        shipping_address: { recipient_name: address.recipient_name, phone: address.phone, address_line1: address.address_line1, address_line2: address.address_line2, landmark: address.landmark, city: address.city, state: address.state, postal_code: address.postal_code, label: address.label },
        subtotal,
        payment_method: formData.get('payment_method'),
        customer_note: 'Customer requested confirmation of estimate and availability before payment.'
      }).select('order_number, order_status, created_at').single();
      if (orderError) throw orderError;
      write('cart', []);
      initHeader();
      root.innerHTML = `<div class="flow-panel order-success"><div class="success-icon">✓</div><p class="eyebrow">Order request submitted</p><h2>${escapeHTML(order.order_number)}</h2><p>Your request is saved to your HASHTAG account. Our team will confirm the configuration, stock and final price before taking payment.</p><div class="summary-row"><span>Delivery city</span><strong>${escapeHTML(address.city)}</strong></div><div class="summary-row"><span>Estimated total</span><strong>${money(subtotal)}</strong></div><div class="summary-row"><span>Payment</span><strong>Not collected</strong></div><a class="button button-primary" href="/account.html" style="margin-top:16px">View your orders <span>↗</span></a></div>`;
    } catch (submitError) {
      errorNode.textContent = submitError.message || 'Could not submit the order. Please retry.';
      button.disabled = false;
      button.innerHTML = 'Submit order request <span>↗</span>';
    }
  });
}

function orderCard(order, events = [], eventsError = null) {
  const address = order.shipping_address || {};
  const items = Array.isArray(order.items) ? order.items : [];
  const date = new Date(order.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  const canCancel = ['received','confirmed'].includes(order.order_status) && order.payment_status === 'unpaid';
  const quoteReady = order.confirmed_total != null && order.confirmed_tax != null && order.delivery_charge != null;
  const finalAmount = quoteReady ? Number(order.confirmed_total) + Number(order.confirmed_tax) + Number(order.delivery_charge) : null;
  const timeline = eventsError ? `<p class="admin-notice is-error">Order update history could not load: ${escapeHTML(eventsError.message)}. Refresh to retry.</p>` : events.length ? `<ol class="order-status-timeline">${events.map(event => `<li><span>${escapeHTML(event.message)}</span><time>${escapeHTML(new Date(event.created_at).toLocaleString('en-IN', {dateStyle:'medium',timeStyle:'short'}))}</time></li>`).join('')}</ol>` : `<p class="summary-note">Status: ${escapeHTML(order.order_status.replaceAll('_',' '))}.</p>`;
  return `<details class="dashboard-card order-card" data-order-id="${escapeHTML(order.id)}"><summary class="order-summary"><span class="order-summary-top"><strong>${escapeHTML(order.order_number)}</strong><time>${escapeHTML(date)}</time></span><span class="order-summary-middle"><strong>${items.map((item) => escapeHTML(item.name)).join(', ')}</strong><span class="status-pill">${escapeHTML(order.order_status.replaceAll('_', ' '))}</span></span><span class="order-summary-bottom"><span>${items.length} item${items.length === 1 ? '' : 's'} · ${quoteReady ? `Final ${money(finalAmount)}` : `Estimate ${money(order.subtotal)}`}</span><span class="order-expand-label">View details <span aria-hidden="true">＋</span></span></span></summary><div class="order-details"><h4>Items</h4>${items.map((item) => `<div class="summary-row"><span>${escapeHTML(item.name)} · ${escapeHTML(item.configuration)} × ${Number(item.quantity)}</span><strong>${money(Number(item.unit_price_estimate) * Number(item.quantity))}</strong></div>`).join('')}<div class="summary-row"><span>Estimated item subtotal (tax extra)</span><strong>${money(order.subtotal)}</strong></div><div class="summary-row"><span>Confirmed item subtotal (tax extra)</span><strong>${order.confirmed_total != null ? money(order.confirmed_total) : 'Pending availability and quote'}</strong></div><div class="summary-row"><span>Tax</span><strong>${order.confirmed_tax != null ? money(order.confirmed_tax) : 'Pending final quote'}</strong></div><div class="summary-row"><span>Delivery charge</span><strong>${order.delivery_charge != null ? money(order.delivery_charge) : 'Pending PIN-code check'}</strong></div><div class="summary-row total"><span>Final amount due</span><strong>${quoteReady ? money(finalAmount) : 'Pending full quote'}</strong></div><div class="summary-row"><span>Payment</span><strong>${escapeHTML(order.payment_method.replaceAll('_', ' '))} · ${order.payment_status === 'paid' ? 'Collected' : 'Due at delivery'}</strong></div><h4>Delivery address</h4><div class="order-address-box"><strong>${escapeHTML(address.recipient_name || '—')}</strong><br>${escapeHTML(address.address_line1 || '')}${address.address_line2 ? `<br>${escapeHTML(address.address_line2)}` : ''}${address.landmark ? `<br>Near ${escapeHTML(address.landmark)}` : ''}<br>${escapeHTML(address.city || '')}, ${escapeHTML(address.state || '')} ${escapeHTML(address.postal_code || '')}<br>Phone: ${escapeHTML(address.phone || '—')}</div><h4>Order updates</h4>${timeline}${canCancel ? `<div class="button-row"><button class="button button-outline" type="button" data-cancel-order="${escapeHTML(order.id)}">Cancel before packing</button></div><p class="summary-note">You can cancel without a fee before packing. After packing, cancellation is handled at delivery and a charge may apply.</p>` : order.order_status === 'packed' || order.order_status === 'out_for_delivery' ? `<p class="summary-note">This order is packed. If you need to refuse delivery, a cancellation charge may apply.</p>` : ''}</div></details>`;
}

async function refreshAccountSafely(products) {
  try { await initAccountLive(products); }
  catch (error) {
    console.error('Customer account refresh failed',error);
    const root=$('#account-content');if(!root)return;
    root.innerHTML='<div class="empty-state"><h2>Account details could not load</h2><p>Check your connection and retry. Your saved orders and addresses are still on your account.</p><button class="button button-outline" type="button" data-retry-account>Retry</button></div>';
    root.querySelector('[data-retry-account]')?.addEventListener('click',()=>refreshAccountSafely(products));
  }
}

export async function initAccountLive(products = []) {
  const root = $('#account-content');
  if (!root) return;
  if (window.__hashtagAccountNotificationChannel) {
    await supabase.removeChannel(window.__hashtagAccountNotificationChannel).catch(() => {});
    window.__hashtagAccountNotificationChannel = null;
  }
  if (!isConfigured) { root.innerHTML = `<div class="empty-state">Connect the HASHTAG account service to load your orders and delivery addresses.</div>`; return; }
  const { user, error: userError } = await getAuthenticatedUser(supabase, 'Customer sign-in');
  if (userError || !user) {
    root.innerHTML = `<div class="empty-state"><h2>Your HASHTAG account</h2><p>Sign in to view orders, delivery addresses, saved laptops and service information.</p><a class="button button-primary" href="/signin.html">Sign in ↗</a> <a class="button button-outline" href="/signup.html">Create account</a></div>`;
    return;
  }
  root.innerHTML = `<section class="flow-panel account-profile"><div><p class="eyebrow">YOUR HASHTAG ACCOUNT</p><h2>${escapeHTML(user.user_metadata?.hashtag_display_name || user.user_metadata?.full_name || user.email?.split('@')[0] || 'HASHTAG customer')}</h2><p>${escapeHTML(user.email||'')}</p>${user.user_metadata?.hashtag_contact_phone ? `<p>Contact phone · ${escapeHTML(user.user_metadata.hashtag_contact_phone)}</p>` : ''}</div><button class="button button-outline" id="account-signout" type="button">Sign out</button></section><nav class="account-tabs" aria-label="Account sections"><a href="#account-orders">Orders</a><a href="#account-addresses">Addresses</a><a href="#account-saved">Saved laptops</a><a href="#account-repairs">Repairs</a><a href="#account-notifications">Alerts <span class="status-pill" id="account-alert-count" hidden></span></a><a href="#account-devices">Devices & warranty</a><a href="#account-support">Support cases</a></nav><div class="account-layout"><section class="flow-panel" id="account-orders"><div class="dashboard-top"><h2>Your orders</h2><a class="text-link" href="/catalog.html">Shop laptops ↗</a></div><div id="account-order-list" class="empty-state">Loading your orders…</div></section><section class="flow-panel" id="account-addresses"><div class="dashboard-top"><h2>Your addresses</h2><button class="button button-outline" id="account-add-address" type="button">＋ Add address</button></div><div id="account-address-list" class="empty-state">Loading your saved addresses…</div><form id="account-address-form" class="address-form-panel" hidden><h3 id="account-address-form-title">New delivery address</h3>${addressFields({}, user.user_metadata?.hashtag_contact_phone || '')}<p id="address-error" class="form-message" role="alert"></p><div class="button-row"><button class="button button-primary" id="account-address-submit" type="submit">Save address</button><button class="button button-outline" id="cancel-account-address" type="button">Cancel</button></div></form></section><section class="flow-panel" id="account-repairs"><div class="dashboard-top"><h2>Repair requests</h2><a class="text-link" href="/repair.html">New request ↗</a></div><div id="account-repair-list" class="empty-state">Loading repair requests…</div></section><section class="flow-panel" id="account-notifications"><div class="dashboard-top"><h2>Notifications</h2><div class="button-row"><button class="button button-outline" id="enable-browser-alerts" type="button" hidden>Enable browser alerts</button><button class="button button-outline" id="mark-all-notifications-read" type="button" hidden>Mark all read</button><button class="button button-outline" id="refresh-notifications" type="button">Refresh</button></div></div><p class="summary-note">New in-app alerts sync while your account is open. Email alerts need a separate transactional email service and are not enabled yet.</p><div id="account-notification-list" class="empty-state">Loading alerts…</div></section><section class="flow-panel" id="account-devices"><h2>Devices & warranty</h2><p class="summary-note">Register a delivered laptop using its serial number. The timeline starts on the delivery date; the current plan covers eligible battery faults, excluding natural capacity loss.</p><div id="account-device-list" class="empty-state">Loading your devices…</div></section><section class="flow-panel" id="account-support"><div class="dashboard-top"><h2>Support cases</h2><span class="summary-note">Order, delivery, warranty or repair help</span></div><form id="support-case-form" class="tech-inline-form"><div class="field-row"><label>Topic<select name="case_type" required><option value="order">Order</option><option value="delivery">Delivery</option><option value="warranty">Warranty</option><option value="repair">Repair</option><option value="other">Other</option></select></label><label>Link an order (optional)<select name="order_id"><option value="">No order selected</option></select></label><label>Link a repair (optional)<select name="repair_request_id"><option value="">No repair selected</option></select></label></div><label>Subject<input name="subject" minlength="4" maxlength="160" required></label><label>Tell us what happened<textarea name="description" minlength="10" maxlength="3000" required></textarea></label><label>Add photos/video if helpful<input name="evidence" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" multiple></label><p class="summary-note">We’ll attach this case to the selected order or repair. Case replies stay in your account. Email notification is unavailable until a transactional mail provider is connected.</p><button class="button button-primary" type="submit">Open support case</button><p class="form-message" role="status"></p></form><div id="account-support-list" class="empty-state">Loading support cases…</div></section><section class="flow-panel" id="account-saved"><h2>Saved laptops</h2><div id="account-wishlist"></div></section><section class="flow-panel"><h2>Repair & support</h2><p class="summary-note">Request service and view the current support process.</p><a class="button button-outline" href="/repair.html">Open repair centre ↗</a><div class="notice">Before a technician accepts a request, the queue shows the laptop, call number, broad area and PIN code. The full address is shown only to the technician who accepts; your email is not shared.</div></section></div>`;
  $('#account-signout')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    button.textContent = 'Signing out…';
    try {
      if (window.__hashtagAccountNotificationChannel) {
        await supabase.removeChannel(window.__hashtagAccountNotificationChannel).catch(() => {});
        window.__hashtagAccountNotificationChannel = null;
      }
      const { error: signoutError } = await supabase.auth.signOut({ scope: 'local' });
      if (signoutError) throw signoutError;
      window.location.assign('/signin.html?signedout=1');
    } catch (error) {
      button.disabled = false;
      button.textContent = 'Sign out';
      window.alert(`Could not sign out. Check your connection and try again. ${error.message || ''}`);
    }
  });
  const uploadCaseEvidence=async(caseId,files,alreadyUploaded,onUploaded)=>{
    for(const file of files){
      const fileKey=`${file.name}:${file.size}:${file.lastModified}`;
      if(alreadyUploaded.has(fileKey))continue;
      if(file.size>20*1024*1024)throw new Error(`${file.name} is over the 20 MB limit.`);
      const safeName=file.name.replace(/[^a-zA-Z0-9._-]/g,'_'),path=`${caseId}/${crypto.randomUUID()}-${safeName}`;
      const {error:uploadError}=await supabase.storage.from('support-evidence').upload(path,file,{contentType:file.type,upsert:false});
      if(uploadError)throw uploadError;
      const {error:recordError}=await supabase.from('support_case_attachments').insert({case_id:caseId,object_path:path,caption:file.name});
      if(recordError)throw recordError;
      alreadyUploaded.add(fileKey);onUploaded(fileKey);
    }
  };
  $('#support-case-form')?.addEventListener('submit',async event=>{
    event.preventDefault();const form=event.currentTarget;if(!form.reportValidity())return;const d=new FormData(form),kind=String(d.get('case_type')),orderId=String(d.get('order_id')||''),repairId=String(d.get('repair_request_id')||''),message=form.querySelector('.form-message'),button=form.querySelector('[type=submit]');
    const files=[...(d.getAll('evidence')||[])].filter(file=>file instanceof File&&file.size),alreadyUploaded=new Set(JSON.parse(form.dataset.evidenceUploaded||'[]'));
    if(form.dataset.supportCaseId&&!files.length){message.textContent='This support case is already open. Select the evidence file again, then retry the upload.';return;}
    if(['order','delivery','warranty'].includes(kind)&&!orderId){message.textContent='Choose the order this case is about.';return;}if(kind==='repair'&&!repairId){message.textContent='Choose the repair request this case is about.';return;}button.disabled=true;button.textContent='Opening case…';message.textContent='';
    try {
      let caseId=form.dataset.supportCaseId;
      if(!caseId){
        const {data:created,error}=await supabase.from('support_cases').insert({case_type:kind,subject:String(d.get('subject')).trim(),description:String(d.get('description')).trim(),order_id:orderId||null,repair_request_id:repairId||null}).select('id').single();
        if(error)throw error;
        caseId=created.id;form.dataset.supportCaseId=caseId;form.dataset.evidenceUploaded='[]';
      }
      button.textContent='Uploading evidence…';
      try { await uploadCaseEvidence(caseId,files,alreadyUploaded,key=>{alreadyUploaded.add(key);form.dataset.evidenceUploaded=JSON.stringify([...alreadyUploaded]);}); }
      catch(uploadError) { message.textContent=`Your case is open, but an evidence file did not upload: ${uploadError.message}. The case will not be duplicated; choose the file again and retry.`;button.disabled=false;button.textContent='Retry evidence upload';return; }
      refreshAccountSafely(products);
    } catch(error) { message.textContent=error.message||'Could not open the case. Check your connection and try again.';button.disabled=false;button.textContent='Open support case'; }
  });
  let editingAccountAddressId = null;
  const openAccountAddressForm = (address = null) => {
    const form = $('#account-address-form');
    if (!form) return;
    editingAccountAddressId = address?.id || null;
    form.hidden = false;
    form.querySelectorAll('input, select').forEach(control => { control.disabled = false; });
    fillAddressForm(form, address || {}, user.user_metadata?.hashtag_contact_phone || '');
    const title = $('#account-address-form-title');if (title) title.textContent = editingAccountAddressId ? 'Edit delivery address' : 'New delivery address';
    const submit = $('#account-address-submit');if (submit) submit.textContent = editingAccountAddressId ? 'Save address changes' : 'Save address';
    $('#address-error').textContent = '';
    form.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  const closeAccountAddressForm = () => {
    const form = $('#account-address-form');
    if (!form) return;
    editingAccountAddressId = null;
    form.hidden = true;
    form.querySelectorAll('input, select').forEach(control => { control.disabled = true; });
    $('#address-error').textContent = '';
  };
  $('#account-add-address')?.addEventListener('click', () => {
    const form = $('#account-address-form');
    if (!form.hidden && !editingAccountAddressId) closeAccountAddressForm();
    else openAccountAddressForm(null);
  });
  $('#cancel-account-address')?.addEventListener('click', closeAccountAddressForm);
  $('#account-address-form')?.querySelectorAll('input, select').forEach((control) => { control.disabled = $('#account-address-form').hidden; });
  $('#account-address-form [name="city"]')?.addEventListener('change', event => {
    const stateSelect = $('#account-address-form [name="state"]');
    if (stateSelect) stateSelect.value = event.currentTarget.value === 'Hyderabad' ? 'Telangana' : event.currentTarget.value === 'Visakhapatnam' ? 'Andhra Pradesh' : '';
  });
  $('#account-address-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const values = Object.fromEntries(['recipient_name','phone','address_line1','address_line2','landmark','city','state','postal_code','label'].map((key) => [key, new FormData(form).get(key)?.toString().trim() || '']));
    values.is_default = Boolean(new FormData(form).get('is_default'));
    if (!validServiceCity(values.city, values.state)) { $('#address-error').textContent = 'Service is currently available in Hyderabad and Visakhapatnam only.'; return; }
    const submit = form.querySelector('[type="submit"]'); submit.disabled = true;$('#address-error').textContent='';
    try {
      if (values.is_default) {
        const {error:defaultError}=await supabase.from('customer_addresses').update({ is_default: false }).eq('user_id', user.id);
        if(defaultError)throw defaultError;
      }
      const { error: writeError } = editingAccountAddressId
        ? await supabase.from('customer_addresses').update({ ...values, user_id: user.id }).eq('id', editingAccountAddressId).eq('user_id', user.id)
        : await supabase.from('customer_addresses').insert({ ...values, user_id: user.id });
      if (writeError) throw writeError;
      editingAccountAddressId = null;
      refreshAccountSafely(products);
    } catch(error) { $('#address-error').textContent=error.message||'Could not save the address. Check your connection and try again.';submit.disabled=false; }
  });
  const accountTables=()=>Promise.all([
    supabase.from('orders').select('*').is('archived_at',null).order('created_at', { ascending: false }),
    supabase.from('customer_addresses').select('*').order('is_default', { ascending: false }).order('created_at', { ascending: false }),
    supabase.from('repair_requests').select('id,ticket_number,laptop_model,serial_number,issue_type,description,service_base,status,created_at,visit_at,completed_at,completion_receipt_code,completion_note').eq('customer_id',user.id).order('created_at', { ascending: false }),
    supabase.from('repair_updates').select('id,repair_request_id,message,created_at').eq('owner_id',user.id).order('created_at', { ascending: false }),
    supabase.from('user_notifications').select('id,event_type,title,message,href,entity_type,entity_id,is_read,created_at').eq('user_id',user.id).order('created_at',{ascending:false}).limit(50),
    supabase.from('customer_devices').select('id,order_id,item_index,model_name,serial_number,warranty_start_at,warranty_months,registered_at').order('registered_at',{ascending:false}),
    supabase.from('support_cases').select('id,case_number,case_type,subject,description,order_id,repair_request_id,status,priority,response_due_at,created_at,updated_at').order('created_at',{ascending:false}),
    supabase.from('repair_payments').select('repair_request_id,receipt_code,amount,method,recorded_at').order('recorded_at',{ascending:false})
  ]);
  const [ordersResult, addressesResult, repairResult, repairUpdatesResult, notificationsResult, devicesResult, casesResult, repairPaymentsResult] = await withSessionRetry(supabase,accountTables,'Customer account data');
  const notificationList=$('#account-notification-list');
  let currentNotifications=notificationsResult.data||[];
  let notificationsError=notificationsResult.error;
  const renderNotifications=rows=>{
    if(!notificationList)return;
    notificationList.classList.remove('empty-state');
    notificationList.classList.add('notification-list');
    const unreadCount=rows.filter(item=>!item.is_read).length;
    const badge=$('#account-alert-count');
    if(badge){badge.textContent=unreadCount?String(unreadCount):'';badge.hidden=unreadCount===0;}
    const markAllBtn=$('#mark-all-notifications-read');
    if(markAllBtn)markAllBtn.hidden=unreadCount===0;
    notificationList.innerHTML=notificationsError?`<p class="admin-notice is-error">Alerts could not load: ${escapeHTML(notificationsError.message)}</p>`:rows.length?rows.map(item=>{const href=item.entity_type==='repair'&&item.entity_id?`/repair.html?repair=${encodeURIComponent(item.entity_id)}#customer-repair-list`:item.href;return `<a class="dashboard-card notification-card ${item.is_read?'':'is-unread'}" href="${escapeHTML(href)}" data-notification="${escapeHTML(item.id)}"><span class="status-pill">${item.is_read?'Read':'New'}</span><strong>${escapeHTML(item.title)}</strong><p>${escapeHTML(item.message)}</p><time>${escapeHTML(new Date(item.created_at).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'}))}</time></a>`}).join(''):'<p>No alerts yet. Order, repair and support updates will appear here.</p>';
  };
  renderNotifications(currentNotifications);
  try {
    window.__hashtagAccountNotificationChannel=supabase.channel(`account-notifications-${user.id}`)
      .on('postgres_changes',{event:'INSERT',schema:'public',table:'user_notifications',filter:`user_id=eq.${user.id}`},payload=>{
        const incoming=payload.new;
        if(!incoming?.id)return;
        notificationsError=null;
        currentNotifications=[incoming,...currentNotifications.filter(item=>item.id!==incoming.id)].slice(0,50);
        renderNotifications(currentNotifications);
        window.__refreshHeaderAlerts?.(user.id);
        if(typeof Notification!=='undefined'&&Notification.permission==='granted'){
          try{new Notification(incoming.title||'HASHTAG update',{body:incoming.message||''});}catch{}
        }
      })
      .subscribe(status=>{if(['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(status))console.warn('Live alerts are temporarily disconnected; use Refresh to check for updates.');});
  } catch(error) { console.warn('Live alerts could not connect; use Refresh to check for updates.',error); }
  const refreshNotifications=async button=>{
    if(button){button.disabled=true;button.textContent='Refreshing…';}
    try {
      const {data,error}=await withSessionRetry(supabase,()=>supabase.from('user_notifications').select('id,event_type,title,message,href,entity_type,entity_id,is_read,created_at').eq('user_id',user.id).order('created_at',{ascending:false}).limit(50),'Notifications');
      if(error){notificationsError=error;if(notificationList)notificationList.innerHTML=`<p class="admin-notice is-error">Alerts could not refresh: ${escapeHTML(error.message)}</p>`;}
      else{notificationsError=null;currentNotifications=data||[];renderNotifications(currentNotifications);}
    } catch(error) {
      notificationsError=error;
      if(notificationList)notificationList.innerHTML='<p class="admin-notice is-error">Alerts could not refresh. Check your connection and try again.</p>';
    } finally { if(button){button.disabled=false;button.textContent='Refresh';} }
  };
  $('#refresh-notifications')?.addEventListener('click',event=>refreshNotifications(event.currentTarget));
  const browserAlertsBtn=$('#enable-browser-alerts');
  if(browserAlertsBtn&&typeof Notification!=='undefined'){
    const syncAlertBtn=()=>{
      if(Notification.permission==='default'){browserAlertsBtn.hidden=false;browserAlertsBtn.textContent='Enable browser alerts';}
      else if(Notification.permission==='granted'){browserAlertsBtn.hidden=false;browserAlertsBtn.textContent='Browser alerts active';browserAlertsBtn.disabled=true;}
      else browserAlertsBtn.hidden=true;
    };
    syncAlertBtn();
    browserAlertsBtn.addEventListener('click',async()=>{
      try{await Notification.requestPermission();}catch{}
      syncAlertBtn();
    });
  }
  $('#mark-all-notifications-read')?.addEventListener('click',async event=>{
    const button=event.currentTarget;
    const unreadIds=currentNotifications.filter(item=>!item.is_read).map(item=>item.id);
    if(!unreadIds.length)return;
    button.disabled=true;button.textContent='Marking read…';
    try{
      const {error}=await supabase.from('user_notifications').update({is_read:true}).in('id',unreadIds);
      if(error)throw error;
      currentNotifications=currentNotifications.map(item=>({...item,is_read:true}));
      renderNotifications(currentNotifications);
      window.__refreshHeaderAlerts?.(user.id);
    }catch(err){
      window.alert(err?.message||'Could not mark notifications as read. Retry in a moment.');
    }finally{
      button.disabled=false;button.textContent='Mark all read';
    }
  });
  notificationList?.addEventListener('click',async event=>{
    const link=event.target.closest('[data-notification]');if(!link)return;
    const row=currentNotifications.find(item=>item.id===link.dataset.notification);if(!row||row.is_read)return;
    event.preventDefault();
    let timeout;
    try {
      const result=await Promise.race([
        supabase.from('user_notifications').update({is_read:true}).eq('id',row.id),
        new Promise(resolve=>{timeout=setTimeout(()=>resolve({error:new Error('Read receipt timed out')}),1500);})
      ]);
      clearTimeout(timeout);
      if(!result.error){row.is_read=true;renderNotifications(currentNotifications);}
    } catch(error) { clearTimeout(timeout);console.warn('Could not mark notification as read before navigation',error); }
    location.assign(link.href);
  });
  const deviceList=$('#account-device-list');
  const registeredDevices=devicesResult.data||[];
  const registeredKey=new Set(registeredDevices.map(device=>`${device.order_id}:${device.item_index}`));
  const registerable=(ordersResult.data||[]).flatMap(order=>order.order_status==='delivered'&&order.delivered_at?(Array.isArray(order.items)?order.items:[]).map((item,index)=>({order,item,index})).filter(row=>!registeredKey.has(`${row.order.id}:${row.index}`)):[]);
  const warrantyEnd=(start,months)=>{const end=new Date(start);end.setMonth(end.getMonth()+Number(months||12));return end;};
  const deviceRepairs=(device)=>(repairResult.data||[]).filter(ticket=>ticket.serial_number&&ticket.serial_number===device.serial_number);
  const deviceReceipts=repairs=>repairs.flatMap(ticket=>[
    ...(ticket.completion_receipt_code?[{code:ticket.completion_receipt_code,detail:`Service receipt · ${ticket.ticket_number} · ${ticket.status.replaceAll('_',' ')}`}]:[]),
    ...(repairPaymentsResult.data||[]).filter(payment=>payment.repair_request_id===ticket.id).map(payment=>({code:payment.receipt_code,detail:`Payment receipt · ${money(payment.amount)} · ${payment.method} · ${new Date(payment.recorded_at).toLocaleDateString('en-IN')}`}))
  ]);
  const renderDeviceCard=device=>{const order=(ordersResult.data||[]).find(row=>row.id===device.order_id),repairs=deviceRepairs(device),receipts=deviceReceipts(repairs),end=warrantyEnd(device.warranty_start_at,device.warranty_months);return `<article class="dashboard-card"><span class="status-pill">Registered device</span><h3>${escapeHTML(device.model_name)}</h3><p>Serial · ${escapeHTML(device.serial_number)}<br>Order · ${escapeHTML(order?.order_number||'HASHTAG order')}<br>Delivered · ${escapeHTML(new Date(device.warranty_start_at).toLocaleDateString('en-IN'))}<br>Battery fault coverage plan · ${Number(device.warranty_months||12)} months · through ${escapeHTML(end.toLocaleDateString('en-IN'))}</p><p class="summary-note">Eligible battery faults only; normal battery-capacity loss is excluded. Coverage is subject to the confirmed model warranty.</p><details class="device-service-history"><summary>Service history · ${repairs.length} repair${repairs.length===1?'':'s'} · ${receipts.length} receipt${receipts.length===1?'':'s'}</summary>${repairs.length?repairs.map(ticket=>`<div class="summary-row"><span><strong>${escapeHTML(ticket.ticket_number)}</strong><small>${escapeHTML(ticket.issue_type)} · ${escapeHTML(ticket.status.replaceAll('_',' '))}${ticket.completed_at?` · completed ${escapeHTML(new Date(ticket.completed_at).toLocaleDateString('en-IN'))}`:''}</small>${ticket.completion_note?`<small>${escapeHTML(ticket.completion_note)}</small>`:''}</span>${ticket.completion_receipt_code?`<strong>Receipt ${escapeHTML(ticket.completion_receipt_code)}</strong>`:'<a class="text-link" href="/account.html#account-repairs">View repair ↗</a>'}</div>`).join(''):'<p class="summary-note">No repairs linked to this laptop yet.</p>'}${receipts.length?`<h4>Receipts</h4>${receipts.map(receipt=>`<div class="summary-row"><span>${escapeHTML(receipt.detail)}</span><strong>${escapeHTML(receipt.code)}</strong></div>`).join('')}`:''}</details><div class="button-row"><a class="button button-outline" href="/repair.html?model=${encodeURIComponent(device.model_name||'')}&serial=${encodeURIComponent(device.serial_number||'')}">Request repair ↗</a><a class="button button-outline" href="/account.html#account-support">Open warranty support</a>${repairs.length?'<a class="text-link" href="/account.html#account-repairs">View all repairs ↗</a>':''}</div></article>`;};
  deviceList.className = 'account-list-stack';
  deviceList.innerHTML=devicesResult.error?`<p class="admin-notice is-error">Devices could not load: ${escapeHTML(devicesResult.error.message)}</p>`:repairPaymentsResult.error?`<p class="admin-notice is-error">Device repair receipts could not load: ${escapeHTML(repairPaymentsResult.error.message)}</p>`:`${registeredDevices.map(renderDeviceCard).join('')}${registerable.map(({order,item,index})=>`<form class="dashboard-card device-register-form" data-device-register><h3>${escapeHTML(item.name||'HASHTAG laptop')}</h3><p>Order ${escapeHTML(order.order_number)} · delivered ${escapeHTML(new Date(order.delivered_at).toLocaleDateString('en-IN'))}</p><input type="hidden" name="order_id" value="${escapeHTML(order.id)}"><input type="hidden" name="item_index" value="${index}"><label>Serial number<input name="serial_number" required minlength="2" maxlength="100"></label><button class="button button-outline" type="submit">Register device & start warranty timeline</button><p class="form-message" role="status"></p></form>`).join('')}${!registeredDevices.length&&!registerable.length?'<div class="empty-state">No delivered laptops are ready to register yet. Delivered orders will appear here.</div>':''}`;
  deviceList?.querySelectorAll('[data-device-register]').forEach(form=>form.addEventListener('submit',async event=>{
    event.preventDefault();if(!form.reportValidity())return;const d=new FormData(form),button=form.querySelector('[type=submit]'),message=form.querySelector('.form-message');button.disabled=true;button.textContent='Registering…';
    try {
      const {error}=await supabase.from('customer_devices').insert({order_id:String(d.get('order_id')),item_index:Number(d.get('item_index')),serial_number:String(d.get('serial_number')).trim()});
      if(error)throw error;
      refreshAccountSafely(products);
    } catch(error) { message.textContent=error.message||'Could not register this device. Check your connection and try again.';button.disabled=false;button.textContent='Register device & start warranty timeline'; }
  }));
  const cases=casesResult.data||[],caseIds=cases.map(item=>item.id);
  const [caseMessagesResult,caseAttachmentsResult]=caseIds.length?await withReadDeadline(Promise.all([
    supabase.from('support_case_messages').select('id,case_id,author_role,body,created_at').in('case_id',caseIds).order('created_at'),
    supabase.from('support_case_attachments').select('id,case_id,object_path,caption,created_at').in('case_id',caseIds).order('created_at')
  ]),'Support case history'):[{data:[],error:null},{data:[],error:null}];
  const caseMessages=caseMessagesResult.data||[],caseAttachments=caseAttachmentsResult.data||[];
  await withReadDeadline(Promise.all(caseAttachments.map(async file=>{const {data,error}=await supabase.storage.from('support-evidence').createSignedUrl(file.object_path,300);file.url=data?.signedUrl||null;file.urlError=error?.message||null;})),'Support evidence links');
  const supportList=$('#account-support-list');
  supportList.className='account-list-stack';
  supportList.innerHTML=casesResult.error?`<p class="admin-notice is-error">Support cases could not load: ${escapeHTML(casesResult.error.message)}</p>`:cases.length?cases.map(item=>`<details class="dashboard-card support-case-card" data-support-case-id="${escapeHTML(item.id)}"><summary class="order-summary"><span class="order-summary-top"><strong>${escapeHTML(item.case_number)}</strong><time>${escapeHTML(new Date(item.created_at).toLocaleDateString('en-IN'))}</time></span><span class="order-summary-middle"><strong>${escapeHTML(item.subject)}</strong><span class="status-pill">${escapeHTML(item.status.replaceAll('_',' '))}</span></span><span class="order-summary-bottom"><span>${escapeHTML(item.case_type)} · ${caseMessages.filter(row=>row.case_id===item.id).length} replies</span><span class="order-expand-label">Open case <span aria-hidden="true">＋</span></span></span></summary><div class="order-details"><p>${escapeHTML(item.description)}</p><p class="summary-note">Target first response · ${escapeHTML(new Date(item.response_due_at).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'}))}</p>${caseAttachments.filter(file=>file.case_id===item.id).map(file=>file.url?`<a class="text-link" target="_blank" rel="noopener noreferrer" href="${escapeHTML(file.url)}">${escapeHTML(file.caption||'View attached evidence')} ↗</a>`:'<p>Evidence is attached.</p>').join('')}${caseMessages.filter(row=>row.case_id===item.id).map(row=>`<div class="support-message ${row.author_role==='admin'?'from-admin':''}"><strong>${row.author_role==='admin'?'HASHTAG support':'You'}</strong><p>${escapeHTML(row.body)}</p><time>${escapeHTML(new Date(row.created_at).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'}))}</time></div>`).join('')||'<p>No replies yet. Your original message is above.</p>'}<form class="tech-inline-form" data-case-reply="${escapeHTML(item.id)}" ${['resolved','closed'].includes(item.status)?'hidden':''}><label>Reply<textarea name="body" required maxlength="3000"></textarea></label><label>Add evidence (optional)<input name="evidence" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" multiple></label><button class="button button-outline" type="submit">Send reply</button><p class="form-message" role="status"></p></form>${['resolved','closed'].includes(item.status)?`<form class="tech-inline-form" data-case-reopen="${escapeHTML(item.id)}"><label>Reopen this case<textarea name="body" required minlength="1" maxlength="3000" placeholder="Tell HASHTAG what still needs attention"></textarea></label><button class="button button-outline" type="submit">Reopen case & send message</button><p class="form-message" role="status"></p></form>`:''}</div></details>`).join(''):'<div class="empty-state">No support cases yet. Open a case above to contact HASHTAG about an order, repair or warranty issue.</div>';
  const supportDetailWarnings=[caseMessagesResult.error?`Reply history could not load: ${caseMessagesResult.error.message}`:'',caseAttachmentsResult.error?`Attachment records could not load: ${caseAttachmentsResult.error.message}`:'',...caseAttachments.filter(file=>file.urlError).map(file=>`An evidence link could not load: ${file.urlError}`)].filter(Boolean);
  if(supportDetailWarnings.length)supportList.insertAdjacentHTML('afterbegin',`<div class="admin-notice is-error">Some support-case details are missing. ${supportDetailWarnings.map(escapeHTML).join(' · ')} Refresh the account page to retry.</div>`);
  if(caseMessagesResult.error)supportList.querySelectorAll('.support-case-card .order-details p').forEach(node=>{if(node.textContent==='No replies yet. Your original message is above.')node.textContent='Reply history is unavailable. Refresh the account page to retry.';});
  $('#support-case-form')?.querySelector('[name=order_id]')?.insertAdjacentHTML('beforeend',(ordersResult.data||[]).map(order=>`<option value="${escapeHTML(order.id)}">${escapeHTML(order.order_number)} · ${escapeHTML(order.order_status)}</option>`).join(''));
  $('#support-case-form')?.querySelector('[name=repair_request_id]')?.insertAdjacentHTML('beforeend',(repairResult.data||[]).map(ticket=>`<option value="${escapeHTML(ticket.id)}">${escapeHTML(ticket.ticket_number)} · ${escapeHTML(ticket.status)}</option>`).join(''));
  supportList?.querySelectorAll('[data-case-reply]').forEach(form=>form.addEventListener('submit',async event=>{
    event.preventDefault();if(!form.reportValidity())return;const d=new FormData(form),button=form.querySelector('[type=submit]'),message=form.querySelector('.form-message'),files=[...(d.getAll('evidence')||[])].filter(file=>file instanceof File&&file.size),alreadyUploaded=new Set(JSON.parse(form.dataset.evidenceUploaded||'[]'));
    if(form.dataset.supportReplyId&&!files.length){message.textContent='Your reply was already sent. Select the evidence file again, then retry its upload.';return;}
    button.disabled=true;button.textContent=form.dataset.supportReplyId?'Uploading evidence…':'Sending…';
    try {
      if(!form.dataset.supportReplyId){
        const {data:reply,error}=await supabase.from('support_case_messages').insert({case_id:form.dataset.caseReply,author_id:user.id,author_role:'customer',body:String(d.get('body')).trim()}).select('id').single();
        if(error)throw error;
        form.dataset.supportReplyId=reply.id;form.dataset.evidenceUploaded='[]';
      }
      try { await uploadCaseEvidence(form.dataset.caseReply,files,alreadyUploaded,key=>{alreadyUploaded.add(key);form.dataset.evidenceUploaded=JSON.stringify([...alreadyUploaded]);}); }
      catch(uploadError) { message.textContent=`Your reply was sent, but evidence did not upload: ${uploadError.message}. It will not send a duplicate reply; choose the file again and retry.`;button.disabled=false;button.textContent='Retry evidence upload';return; }
      refreshAccountSafely(products);
    } catch(error) { message.textContent=error.message||'Could not send the reply. Check your connection and try again.';button.disabled=false;button.textContent='Send reply'; }
  }));
  supportList?.querySelectorAll('[data-case-reopen]').forEach(form=>form.addEventListener('submit',async event=>{
    event.preventDefault();if(!form.reportValidity())return;const d=new FormData(form),button=form.querySelector('[type=submit]'),message=form.querySelector('.form-message');button.disabled=true;button.textContent='Reopening…';message.textContent='';
    try {
      const {error}=await supabase.rpc('reopen_support_case',{p_case_id:form.dataset.caseReopen,p_message:String(d.get('body')||'').trim()});
      if(error)throw error;
      refreshAccountSafely(products);
    } catch(error) { message.textContent=error.message||'Could not reopen the case. Check your connection and try again.';button.disabled=false;button.textContent='Reopen case & send message'; }
  }));
  const orderList = $('#account-order-list');
  let orderEvents=[];
  let orderEventsError=null;
  const orderIds=(ordersResult.data||[]).map(order=>order.id);
  if(orderIds.length){
    const {data:events,error:eventError}=await withReadDeadline(supabase.from('order_status_events').select('id,order_id,event_type,message,created_at').in('order_id',orderIds).order('created_at',{ascending:false}),'Order timeline');
    if(eventError)orderEventsError=eventError;else orderEvents=events||[];
  }
  const eventMap=new Map();
  for(const event of orderEvents){if(!eventMap.has(event.order_id))eventMap.set(event.order_id,[]);eventMap.get(event.order_id).push(event);}
  orderList.className = 'account-list-stack';
  orderList.innerHTML = ordersResult.error ? `<p class="admin-notice is-error">Could not load orders: ${escapeHTML(ordersResult.error.message)}</p>` : ordersResult.data?.length ? ordersResult.data.map(order=>orderCard(order,eventMap.get(order.id)||[],orderEventsError)).join('') : `<div class="empty-state">No orders yet.<br><a class="text-link" href="/catalog.html">Browse ready-made laptops ↗</a></div>`;
  if(orderEventsError&&ordersResult.data?.length)orderList.insertAdjacentHTML('afterbegin',`<p class="admin-notice is-error">Order update history could not load: ${escapeHTML(orderEventsError.message)}. Refresh the account page to retry.</p>`);
  orderList.querySelectorAll('[data-cancel-order]').forEach(button=>button.addEventListener('click',async()=>{
    if(!window.confirm('Cancel this unpaid order before it is packed? No cancellation fee applies before packing.'))return;
    button.disabled=true;button.textContent='Cancelling…';
    try {
      const {data,error:cancelError}=await supabase.from('orders').update({order_status:'cancelled'}).eq('id',button.dataset.cancelOrder).eq('user_id',user.id).select('id').maybeSingle();
      if(cancelError||!data)throw cancelError||new Error('This order can no longer be cancelled here. Contact HASHTAG support if you need help.');
      refreshAccountSafely(products);
    } catch(error) { button.disabled=false;button.textContent='Cancel before packing';window.alert(error.message||'Could not cancel this order. Check your connection and try again.'); }
  }));
  const addressList = $('#account-address-list');
  addressList.className = 'account-list-stack';
  addressList.innerHTML = addressesResult.error ? `<p class="admin-notice is-error">Could not load addresses: ${escapeHTML(addressesResult.error.message)}</p>` : addressesResult.data?.length ? addressesResult.data.map((address) => addressCard(address, false, false)).join('') : `<div class="empty-state">No saved addresses yet.</div>`;
  const repairList = $('#account-repair-list');
  repairList.className = 'account-list-stack';
  repairList.innerHTML = repairResult.error ? `<p class="admin-notice is-error">Could not load repair requests: ${escapeHTML(repairResult.error.message)}</p>` : repairResult.data?.length ? repairResult.data.map((ticket) => `<details class="dashboard-card" data-repair-id="${escapeHTML(ticket.id)}"><summary class="order-summary"><span class="order-summary-top"><strong>${escapeHTML(ticket.ticket_number)}</strong><time>${escapeHTML(new Date(ticket.created_at).toLocaleDateString('en-IN'))}</time></span><span class="order-summary-middle"><strong>${escapeHTML(ticket.laptop_model)} · ${escapeHTML(ticket.issue_type)}</strong><span class="status-pill">${escapeHTML(ticket.status.replaceAll('_',' '))}</span></span><span class="order-summary-bottom"><span>${escapeHTML(ticket.service_base)} service base</span><span class="order-expand-label">Updates <span aria-hidden="true">＋</span></span></span></summary><div class="order-details"><p>${escapeHTML(ticket.description)}</p>${repairUpdatesResult.data?.filter((update) => update.repair_request_id === ticket.id).map((update) => `<p>${escapeHTML(update.message)} · ${escapeHTML(new Date(update.created_at).toLocaleString('en-IN'))}</p>`).join('') || '<p>No updates yet.</p>'}<a class="text-link" href="/repair.html">Open repair centre ↗</a></div></details>`).join('') : `<div class="empty-state">No repair requests yet.<br><a class="text-link" href="/repair.html">Request service ↗</a></div>`;
  if(repairUpdatesResult.error){
    repairList.insertAdjacentHTML('afterbegin',`<p class="admin-notice is-error">Repair updates could not load: ${escapeHTML(repairUpdatesResult.error.message)}. Refresh the account page to retry.</p>`);
    repairList.querySelectorAll('.order-details p').forEach(node=>{if(node.textContent==='No updates yet.')node.textContent='Repair updates are unavailable. Refresh the account page to retry.';});
  }
  const linkedParams=new URLSearchParams(location.search),linkedId=linkedParams.get('order'),linkedType='order';
  const focusAccountRecord=(type,id)=>{
    if(!id||!['order','repair','case'].includes(type))return;
    const attr={order:'data-order-id',repair:'data-repair-id',case:'data-support-case-id'}[type];
    const target=document.querySelector(`[${attr}="${CSS.escape(id)}"]`);
    if(target){target.open=true;requestAnimationFrame(()=>target.scrollIntoView({behavior:'smooth',block:'center'}));}
  };
  focusAccountRecord(linkedType,linkedId);focusAccountRecord('repair',linkedParams.get('repair'));focusAccountRecord('case',linkedParams.get('case'));
  let wish = localRead('wishlist', []);
  const wishRoot = $('#account-wishlist');
  const loadSavedRows = () => supabase.from('saved_laptops').select('product_id').eq('user_id', user.id).order('created_at', { ascending: false });
  let { data: savedRows, error: savedError } = await withReadDeadline(loadSavedRows(), 'Saved laptops');
  if (savedError && (savedError.status === 401 || savedError.status === 403 || savedError.code === '42501')) {
    const { data: refreshed, error: refreshError } = await withReadDeadline(supabase.auth.refreshSession(), 'Account session refresh');
    if (!refreshError && refreshed.session?.user?.id === user.id) {
      ({ data: savedRows, error: savedError } = await withReadDeadline(loadSavedRows(), 'Saved laptops retry'));
    }
  }
  wish = savedError ? [] : (savedRows || []).map((row) => row.product_id);
  localStorage.setItem('ht.wishlist', JSON.stringify(wish));
  wishRoot.innerHTML = savedError
    ? `<p class="form-message" role="alert">Saved laptops could not load: ${escapeHTML(savedError.message)} <button class="text-link" type="button" data-retry-saved-laptops>Retry</button></p>`
    : wish.length ? wish.map((id) => { const product = products.find((item) => item.id === id); return product ? `<div class="summary-row"><a href="/product.html?id=${encodeURIComponent(id)}">${escapeHTML(product.name)} · ${escapeHTML(product.title)}</a><a class="text-link" href="/product.html?id=${encodeURIComponent(id)}">View laptop ↗</a><button class="text-link" type="button" data-remove-saved="${escapeHTML(id)}">Remove</button></div>` : ''; }).join('')
      : `<p class="summary-note">Your saved laptops will appear here across devices.</p>`;
  wishRoot.querySelector('[data-retry-saved-laptops]')?.addEventListener('click', () => refreshAccountSafely(products));
  wishRoot.querySelectorAll('[data-remove-saved]').forEach((button) => button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      const { error: removeError } = await supabase.from('saved_laptops').delete().eq('user_id', user.id).eq('product_id', button.dataset.removeSaved);
      if (removeError) throw removeError;
      localStorage.setItem('ht.wishlist', JSON.stringify(wish.filter((id) => id !== button.dataset.removeSaved)));
      refreshAccountSafely(products);
    } catch(error) { button.disabled=false;window.alert(`Could not remove saved laptop. Check your connection and try again. ${error.message||''}`); }
  }));
  addressList.querySelectorAll('[data-edit-address]').forEach((button) => button.addEventListener('click', () => {
    const target = (addressesResult.data || []).find((row) => row.id === button.dataset.editAddress);
    if (target) openAccountAddressForm(target);
  }));
  addressList.querySelectorAll('[data-delete-address]').forEach((button) => button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      const { error: deleteError } = await supabase.from('customer_addresses').delete().eq('id', button.dataset.deleteAddress);
      if (deleteError) throw deleteError;
      refreshAccountSafely(products);
    } catch(error) { button.disabled=false;window.alert(`Could not delete the address. Check your connection and try again. ${error.message||''}`); }
  }));
}
