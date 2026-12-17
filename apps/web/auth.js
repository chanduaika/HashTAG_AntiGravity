import { isConfigured, supabase } from './supabase.js';

const $ = (selector) => document.querySelector(selector);
const page = document.body.dataset.page;
const message = $('#auth-message');
const setMessage = (text, kind = 'info') => {
  if (!message) return;
  message.textContent = text;
  message.dataset.kind = kind;
};
const setConfigMessage = () => {
  const target = $('#auth-config-message');
  if (!target) return;
  target.textContent = isConfigured
    ? 'Secure account service connected. Sign up with email and password; phone is for contact only.'
    : 'Account backend is not connected yet. This form will not send or save your details. Add the project URL and publishable key to .env.local to enable it.';
};
const asE164 = (input) => {
  const raw = input.trim().replace(/[\s().-]/g, '');
  if (raw.startsWith('+')) return /^\+[1-9]\d{7,14}$/.test(raw) ? raw : null;
  const digits = raw.replace(/\D/g, '');
  if (/^[6-9]\d{9}$/.test(digits)) return `+91${digits}`;
  if (/^91[6-9]\d{9}$/.test(digits)) return `+${digits}`;
  return null;
};
const genericAuthError = (error) => {
  const details = String(error?.message || '').toLowerCase();
  if (details.includes('rate limit') || details.includes('too many')) return 'Too many attempts. Wait a little, then try again.';
  if (details.includes('already') || details.includes('registered') || details.includes('exists')) return 'An account already uses this email. Sign in with that account instead.';
  if (details.includes('invalid login credentials')) return 'That email and password do not match. Check them and try again.';
  if (details.includes('password')) return error.message;
  return error?.message || 'Something went wrong. Please try again in a moment.';
};
const nextPath = () => {
  const value = new URLSearchParams(location.search).get('next') || '/account.html';
  return value.startsWith('/') && !value.startsWith('//') ? value : '/account.html';
};
const preserveNextLinks = () => {
  const next = new URLSearchParams(location.search).get('next');
  if (!next) return;
  document.querySelectorAll('a[href="/signin.html"], a[href="/signup.html"]').forEach((link) => {
    const target = link.getAttribute('href');
    if (!target.includes(`next=`)) link.href = `${target}?next=${encodeURIComponent(nextPath())}`;
  });
};

async function initSignup() {
  const form = $('#signup-form');
  if (!form) return;
  setConfigMessage();

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('[type=submit]');
    const displayName = $('#signup-name').value.trim().replace(/\s+/g,' ');
    const email = $('#signup-email').value.trim().toLowerCase();
    const phone = asE164($('#signup-phone').value);
    const password = $('#signup-password').value;
    const confirmPassword = $('#signup-password-confirm').value;

    if (!isConfigured) {
      setMessage('Sign up is unavailable until the HASHTAG Supabase project is connected. Your details were not sent or saved.', 'error');
      return;
    }
    if (displayName.length < 2) {
      setMessage('Enter the name you want shown on your HASHTAG account.', 'error');
      return;
    }
    if (!phone) {
      setMessage('Enter a valid Indian phone number for contact, for example +91 9876543210.', 'error');
      return;
    }
    if (password !== confirmPassword) {
      setMessage('The passwords don’t match. Please check them and try again.', 'error');
      return;
    }

    button.disabled = true;
    setMessage('Creating your HASHTAG account…');
    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { hashtag_display_name: displayName, hashtag_contact_phone: phone } },
      });
      if (error) throw error;
      if (!data.session) {
        setMessage('Account creation needs a session. Check Supabase Authentication settings and turn Confirm email off for this test flow.', 'error');
        return;
      }
      setMessage('Account created. You’re signed in.');
      window.setTimeout(() => window.location.assign(nextPath()), 500);
    } catch (error) {
      setMessage(genericAuthError(error), 'error');
    } finally {
      button.disabled = false;
    }
  });
}

async function initSignin() {
  const form = $('#signin-form');
  if (!form) return;
  setConfigMessage();
  if (new URLSearchParams(location.search).has('signedout')) {
    setMessage('You’ve been signed out. Sign in again with your email and password.');
  }
  if (new URLSearchParams(location.search).has('password-reset')) {
    setMessage('Your password was updated. Sign in with your new password.');
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('[type=submit]');
    const email = $('#signin-email').value.trim().toLowerCase();
    const password = $('#signin-password').value;

    if (!isConfigured) {
      setMessage('Sign-in is unavailable until the HASHTAG Supabase project is connected. Your details were not sent.', 'error');
      return;
    }

    button.disabled = true;
    setMessage('Signing in securely…');
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      window.location.assign(nextPath());
    } catch (error) {
      setMessage(genericAuthError(error), 'error');
      button.disabled = false;
    }
  });
}

async function initPasswordReset() {
  const requestForm = $('#password-reset-request-form');
  const updateForm = $('#password-reset-update-form');
  if (!requestForm || !updateForm) return;
  setConfigMessage();
  const query = new URLSearchParams(location.search);
  const audience = query.get('audience') === 'technician' ? 'technician' : 'customer';
  const requestMessage = $('#reset-request-message');
  const updateMessage = $('#reset-update-message');
  const showRecoveryForm = () => {
    requestForm.hidden = true;
    updateForm.hidden = false;
    $('#reset-new-password')?.focus();
  };

  requestForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = requestForm.querySelector('[type=submit]');
    const email = $('#reset-email').value.trim().toLowerCase();
    if (!isConfigured) {
      requestMessage.textContent = 'Password recovery is unavailable until HASHTAG Supabase is connected.';
      requestMessage.dataset.kind = 'error';
      return;
    }
    button.disabled = true;
    requestMessage.textContent = 'Sending reset instructions…';
    requestMessage.dataset.kind = 'info';
    try {
      const redirectTo = new URL('/reset-password.html', location.origin);
      redirectTo.searchParams.set('mode', 'update');
      if (audience === 'technician') redirectTo.searchParams.set('audience', 'technician');
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: redirectTo.toString() });
      if (error) throw error;
      requestMessage.textContent = 'If an account exists for that email, reset instructions have been sent. Check your inbox and spam folder.';
    } catch (error) {
      requestMessage.textContent = genericAuthError(error);
      requestMessage.dataset.kind = 'error';
    } finally {
      button.disabled = false;
    }
  });

  updateForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = updateForm.querySelector('[type=submit]');
    const password = $('#reset-new-password').value;
    const confirmation = $('#reset-confirm-password').value;
    if (password !== confirmation) {
      updateMessage.textContent = 'The passwords do not match.';
      return;
    }
    if (!isConfigured) {
      updateMessage.textContent = 'Password recovery is unavailable until HASHTAG Supabase is connected.';
      return;
    }
    button.disabled = true;
    updateMessage.textContent = 'Updating your password…';
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      await supabase.auth.signOut({ scope: 'local' });
      const signInPath = audience === 'technician' ? '/technician-signin.html' : '/signin.html';
      window.location.assign(`${signInPath}?password-reset=1`);
    } catch (error) {
      updateMessage.textContent = genericAuthError(error);
      updateMessage.dataset.kind = 'error';
      button.disabled = false;
    }
  });

  if (query.get('mode') === 'update') {
    if (!isConfigured) {
      requestMessage.textContent = 'Password recovery is unavailable until HASHTAG Supabase is connected.';
      requestMessage.dataset.kind = 'error';
      return;
    }
    supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') showRecoveryForm();
    });
    try {
      const { data, error } = await supabase.auth.getSession();
      if (error) throw error;
      if (data.session) showRecoveryForm();
      else {
        requestMessage.textContent = 'This reset link is invalid or expired. Request a new one below.';
        requestMessage.dataset.kind = 'error';
      }
    } catch (error) {
      requestMessage.textContent = `Could not validate the reset link. ${genericAuthError(error)}`;
      requestMessage.dataset.kind = 'error';
    }
  }
}

async function initAccountSession() {
  const target = $('#account-auth-status');
  if (!target) return;
  if (!isConfigured) {
    target.innerHTML = '<h3>Account services are waiting for setup</h3><p>This preview will not sign you in or store account details until the HASHTAG backend is connected.</p><a class="button button-primary" href="/signup.html">Create account <span>↗</span></a>';
    return;
  }

  const { data, error } = await supabase.auth.getUser();
  if (error) console.error('Unable to load the signed-in user:', error.message);
  const user = data.user;
  if (!user) {
    target.innerHTML = '<h3>You’re signed out</h3><p>Sign in to see your HASHTAG account and saved contact details.</p><a class="button button-primary" href="/signin.html">Sign in <span>↗</span></a>';
    return;
  }

  const contactPhone = user.user_metadata?.hashtag_contact_phone || '';
  const displayName=user.user_metadata?.hashtag_display_name||user.user_metadata?.full_name||user.email?.split('@')[0]||'HASHTAG customer';
  target.innerHTML = `<h3>${escapeHTML(displayName)}</h3><p>${escapeHTML(user.email||'')} · Your account uses this email and password.</p>${contactPhone ? `<p>Contact number: ${escapeHTML(contactPhone)}</p>` : ''}<button class="button button-outline" id="signout-button" type="button">Sign out</button>`;
  $('#signout-button')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    button.textContent = 'Signing out…';
    const { error: signoutError } = await supabase.auth.signOut({ scope: 'local' });
    if (!signoutError) {
      window.location.assign('/signin.html?signedout=1');
      return;
    }
    button.disabled = false;
    button.textContent = 'Sign out';
    console.error('Sign out failed:', signoutError.message);
  });
}

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
}

setConfigMessage();
preserveNextLinks();
if (page === 'signup') initSignup();
if (page === 'signin') initSignin();
if (page === 'account') initAccountSession();
if (page === 'reset-password') initPasswordReset();
