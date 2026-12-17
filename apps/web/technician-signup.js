import { isConfigured, supabase } from './supabase.js';

const $ = (selector, root = document) => root.querySelector(selector);
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const e164 = (value) => {
  const raw = value.trim().replace(/[\s().-]/g, '');
  if (raw.startsWith('+')) return /^\+[1-9]\d{7,14}$/.test(raw) ? raw : null;
  const digits = raw.replace(/\D/g, '');
  if (/^[6-9]\d{9}$/.test(digits)) return `+91${digits}`;
  if (/^91[6-9]\d{9}$/.test(digits)) return `+${digits}`;
  return null;
};

export async function initTechnicianSignup() {
  const root = $('#technician-signup-app');
  if (!root) return;
  if (!isConfigured) {
    root.innerHTML = '<div class="empty-state">Technician account creation is unavailable until the HASHTAG Supabase project is connected. No details were sent or saved.</div>';
    return;
  }

  let currentUser = (await supabase.auth.getUser()).data.user;
  const renderSignIn = (message = '') => {
    root.innerHTML = `<div class="flow-grid"><section class="flow-panel"><h2>Sign in to apply</h2><p class="summary-note">If you already have a HASHTAG customer account, use it here to submit a technician application.</p><form id="tech-apply-signin"><div class="field"><label>Email address</label><input name="email" type="email" autocomplete="username" required></div><div class="field"><label>Password</label><input name="password" type="password" autocomplete="current-password" required></div><p class="form-message" role="alert">${esc(message)}</p><button class="button button-primary flow-submit" type="submit">Sign in and continue ↗</button></form><p class="auth-switch">Need a HASHTAG account? <button class="text-link" type="button" data-show-tech-create>Create technician account</button></p></section><aside class="flow-panel"><h2>Technician access</h2><p class="summary-note">An account lets you submit an application. The repair dashboard opens only after HASHTAG approves your service base and activates your technician profile.</p></aside></div>`;
    $('#tech-apply-signin', root).addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget, button = form.querySelector('[type=submit]'), messageNode = form.querySelector('.form-message');
      button.disabled = true;
      messageNode.textContent = 'Signing in…';
      const data = new FormData(form);
      const result = await supabase.auth.signInWithPassword({email:String(data.get('email')).trim().toLowerCase(),password:data.get('password')});
      if (result.error) { messageNode.textContent = result.error.message; button.disabled = false; return; }
      currentUser = result.data.user;
      await renderApplication(currentUser, currentUser.user_metadata || {});
    });
    $('[data-show-tech-create]', root).addEventListener('click', () => renderCreateAccount());
  };

  const renderCreateAccount = (message = '') => {
    root.innerHTML = `<div class="flow-grid"><section class="flow-panel"><h2>Create a technician account</h2><p class="summary-note">Use your real contact details. Your service base and technician role will be reviewed before dashboard access.</p><form id="tech-create-account"><div class="field"><label>Full name</label><input name="display_name" autocomplete="name" minlength="2" maxlength="100" required></div><div class="field"><label>Email address</label><input name="email" type="email" autocomplete="email" required></div><div class="field"><label>Phone for service calls</label><input name="contact_phone" type="tel" autocomplete="tel" inputmode="tel" pattern="[+0-9 ()-]{8,20}" maxlength="20" placeholder="+91 9876543210" required></div><div class="field"><label>Preferred service base</label><select name="service_base" required><option value="">Choose a base</option><option>Hyderabad</option><option>Visakhapatnam</option></select></div><div class="field"><label>Password</label><input name="password" type="password" autocomplete="new-password" minlength="8" required></div><div class="field"><label>Confirm password</label><input name="password_confirm" type="password" autocomplete="new-password" minlength="8" required></div><p class="form-message" role="alert">${esc(message)}</p><button class="button button-primary flow-submit" type="submit">Create account & continue ↗</button></form><p class="auth-switch">Already have an account? <button class="text-link" type="button" data-show-tech-signin>Sign in to apply</button></p></section><aside class="flow-panel"><h2>Approval before access</h2><p class="summary-note">Your account is stored securely in HASHTAG Auth. Creating it does not grant access to customer jobs. HASHTAG operations must review your application and activate your technician profile.</p></aside></div>`;
    $('#tech-create-account', root).addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      if (!form.reportValidity()) return;
      const data = new FormData(form), button = form.querySelector('[type=submit]'), messageNode = form.querySelector('.form-message');
      const phone = e164(String(data.get('contact_phone')));
      if (!phone) { messageNode.textContent = 'Enter a valid Indian contact number, for example +91 9876543210.'; return; }
      if (data.get('password') !== data.get('password_confirm')) { messageNode.textContent = 'The passwords do not match.'; return; }
      button.disabled = true;
      messageNode.textContent = 'Creating your HASHTAG account…';
      const applicationDetails = {hashtag_technician_name:String(data.get('display_name')).trim(),hashtag_technician_phone:phone,hashtag_technician_base:String(data.get('service_base'))};
      const result = await supabase.auth.signUp({
        email:String(data.get('email')).trim().toLowerCase(),
        password:String(data.get('password')),
        options:{data:applicationDetails,emailRedirectTo:`${location.origin}/technician-signup.html`},
      });
      if (result.error) { messageNode.textContent = result.error.message; button.disabled = false; return; }
      if (!result.data.session || !result.data.user) {
        if (result.data.user?.identities?.length === 0) messageNode.textContent = 'An account may already use this email. Sign in with that account to apply.';
        else messageNode.textContent = 'Your account was created. Confirm your email if prompted, then return here and sign in to submit your technician application.';
        button.disabled = false;
        return;
      }
      currentUser = result.data.user;
      await renderApplication(currentUser, applicationDetails);
    });
    $('[data-show-tech-signin]', root).addEventListener('click', () => renderSignIn());
  };

  const renderApplication = async (user, defaults = {}) => {
    const active = await supabase.from('technician_profiles').select('user_id,is_active').eq('user_id', user.id).maybeSingle();
    if (active.data?.is_active) {
      root.innerHTML = '<div class="empty-state"><h2>You already have technician access.</h2><a class="button button-primary" href="/technician.html">Open technician dashboard ↗</a></div>';
      return;
    }
    const previous = await supabase.from('technician_applications').select('display_name,contact_phone,service_base,status,created_at,reviewed_at').eq('user_id', user.id).maybeSingle();
    if (previous.error) {
      root.innerHTML = `<div class="empty-state">Could not check your application: ${esc(previous.error.message)}</div>`;
      return;
    }
    if (previous.data) {
      const item = previous.data;
      const state = item.status === 'pending' ? 'Application pending review' : item.status === 'approved' ? 'Application approved · finishing account setup' : 'Application not approved';
      root.innerHTML = `<section class="flow-panel application-status"><p class="eyebrow">TECHNICIAN APPLICATION</p><h2>${esc(state)}</h2><div class="summary-row"><span>Name</span><strong>${esc(item.display_name)}</strong></div><div class="summary-row"><span>Service base</span><strong>${esc(item.service_base)}</strong></div><div class="summary-row"><span>Submitted</span><strong>${esc(new Date(item.created_at).toLocaleDateString('en-IN'))}</strong></div><p class="summary-note">${item.status==='pending'?'HASHTAG operations will review your details before enabling access. You cannot see repair requests while the application is pending.':item.status==='approved'?'Your profile is being activated. Try the separate technician sign-in in a moment.':'Contact HASHTAG operations if you believe this decision is incorrect.'}</p><div class="button-row"><a class="button button-outline" href="/technician-signin.html">Technician sign in</a><button class="button button-outline" type="button" id="tech-application-signout">Sign out</button></div></section>`;
      $('#tech-application-signout', root).addEventListener('click', async () => { await supabase.auth.signOut({scope:'local'}); location.assign('/technician-signin.html'); });
      return;
    }
    const values = {
      display_name:defaults.hashtag_technician_name || defaults.display_name || '',
      contact_phone:defaults.hashtag_technician_phone || defaults.contact_phone || '',
      service_base:defaults.hashtag_technician_base || defaults.service_base || '',
    };
    root.innerHTML = `<section class="flow-panel"><p class="eyebrow">TECHNICIAN APPLICATION</p><h2>Request technician access.</h2><p class="summary-note">Account: ${esc(user.email)} · Applications are reviewed by HASHTAG before dashboard access.</p><form id="tech-application-form"><div class="field"><label>Full name</label><input name="display_name" minlength="2" maxlength="100" value="${esc(values.display_name)}" required></div><div class="field"><label>Phone for service calls</label><input name="contact_phone" type="tel" inputmode="tel" pattern="[+0-9 ()-]{8,20}" maxlength="20" value="${esc(values.contact_phone)}" required></div><div class="field"><label>Preferred service base</label><select name="service_base" required><option value="">Choose a base</option><option ${values.service_base==='Hyderabad'?'selected':''}>Hyderabad</option><option ${values.service_base==='Visakhapatnam'?'selected':''}>Visakhapatnam</option></select></div><p class="form-message" role="alert"></p><button class="button button-primary" type="submit">Submit application ↗</button></form></section>`;
    $('#tech-application-form', root).addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      if (!form.reportValidity()) return;
      const data = new FormData(form), button = form.querySelector('[type=submit]'), message = form.querySelector('.form-message');
      const phone = e164(String(data.get('contact_phone')));
      if (!phone) { message.textContent = 'Enter a valid Indian contact number, for example +91 9876543210.'; return; }
      button.disabled = true;
      message.textContent = 'Submitting application…';
      const {error} = await supabase.from('technician_applications').insert({
        user_id:user.id,
        display_name:String(data.get('display_name')).trim(),
        contact_phone:phone,
        service_base:String(data.get('service_base')),
      });
      if (error) { message.textContent = error.message; button.disabled = false; return; }
      await renderApplication(user, values);
    });
  };

  if (currentUser) await renderApplication(currentUser, currentUser.user_metadata || {});
  else renderCreateAccount();
}
