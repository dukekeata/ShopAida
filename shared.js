const ShopAida = (function() {
  const API_BASE = window.API_BASE !== undefined ? window.API_BASE : (
    window.location.protocol === 'file:'
      ? 'http://localhost:3000'
      : (window.location.port === '5500' ? `${window.location.protocol}//${window.location.hostname}:3000` : '')
  );

  function getRootPath() {
    const p = window.location.pathname || '';
    if (/\/category\/[^/]+\/[^/]+/.test(p)) return '../../';
    if (p.includes('/category/') || p.includes('/product/')) return '../';
    return './';
  }

  function getCurrentUser() {
    try {
      return JSON.parse(localStorage.getItem('user') || 'null');
    } catch (err) {
      return null;
    }
  }

  function getAuthHeaders() {
    const token = localStorage.getItem('authToken');
    return token ? { Authorization: `Bearer ${token}` } : {};
  }

  function formatCurrency(amount, currency = 'NGN') {
    if (amount == null || Number.isNaN(Number(amount))) return '-';
    return new Intl.NumberFormat('en-NG', {
      style: 'currency',
      currency
    }).format(Number(amount));
  }

  async function signOut(event) {
    if (event) event.preventDefault();
    try {
      await fetch(`${API_BASE}/api/auth/logout`, { method: 'POST', credentials: 'include' });
    } catch (e) { /* ignore network errors during sign out */ }
    localStorage.removeItem('user');
    localStorage.removeItem('authToken');
    localStorage.removeItem('afterLoginRedirect');
    window.location.href = getRootPath() + 'login.html';
  }

  function updateAuthNav() {
    const user = getCurrentUser();
    const root = getRootPath();
    const authLink = document.getElementById('auth-link');
    const authText = document.getElementById('auth-text');
    const profileLink = document.getElementById('profile-link');

    if (profileLink) {
      profileLink.href = root + 'profile.html';
    }

    if (user) {
      if (authText) authText.textContent = 'Sign Out';
      if (authLink) {
        authLink.href = '#';
        authLink.onclick = signOut;
      }
      if (profileLink) {
        profileLink.style.display = 'inline-flex';
      }
    } else {
      if (authText) authText.textContent = 'Login';
      if (authLink) {
        authLink.href = root + 'login.html';
        authLink.onclick = null;
      }
      if (profileLink) {
        profileLink.style.display = 'none';
      }
    }

    updateAdminNav();
  }

  function updateAdminNav() {
    const user = getCurrentUser();
    const nav = document.querySelector('.navbar-links');
    if (!nav) return;
    const root = getRootPath();

    let adminLink = document.getElementById('admin-link');
    if (user?.role === 'admin') {
      if (!adminLink) {
        adminLink = document.createElement('a');
        adminLink.id = 'admin-link';
        adminLink.innerHTML = '<i class="fas fa-tachometer-alt nav-icon" aria-hidden="true"></i>Admin';
        adminLink.style.display = 'inline-flex';
        const authLink = document.getElementById('auth-link');
        nav.insertBefore(adminLink, authLink || null);
      }
      adminLink.href = root + 'admin.html';
      adminLink.style.display = 'inline-flex';
    } else if (adminLink) {
      adminLink.style.display = 'none';
    }
  }

  function requireLogin(redirectPath = window.location.pathname) {
    if (!getCurrentUser()) {
      localStorage.setItem('afterLoginRedirect', redirectPath);
      window.location.href = getRootPath() + 'login.html';
      return false;
    }
    return true;
  }

  async function submitNewsletter(form) {
    const input = form.querySelector('input[type="email"]');
    const button = form.querySelector('button[type="submit"], button:not([type])');
    let feedback = form.nextElementSibling;
    if (!feedback || !feedback.classList.contains('newsletter-feedback')) {
      feedback = document.createElement('div');
      feedback.className = 'newsletter-feedback';
      feedback.setAttribute('role', 'status');
      feedback.setAttribute('aria-live', 'polite');
      form.insertAdjacentElement('afterend', feedback);
    }

    const originalText = button ? button.textContent : '';
    if (button) {
      button.disabled = true;
      button.textContent = 'Joining...';
    }

    try {
      const response = await fetch(`${API_BASE}/api/newsletter`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: input ? input.value.trim() : '' })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || data.message || 'Could not subscribe. Please try again.');
      feedback.textContent = data.message || 'Thanks for subscribing!';
      feedback.style.color = '#2e7d32';
      form.reset();
    } catch (error) {
      feedback.textContent = error.message || 'Could not subscribe. Please check your connection and try again.';
      feedback.style.color = '#c62828';
    } finally {
      if (button) {
        button.disabled = false;
        button.textContent = originalText;
      }
    }
  }

  document.addEventListener('submit', event => {
    const form = event.target;
    if (!form.matches('.newsletter-form')) return;
    event.preventDefault();
    submitNewsletter(form);
  });

  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('form[onsubmit]').forEach(form => form.removeAttribute('onsubmit'));
    updateAuthNav();
  });

  return {
    API_BASE,
    getRootPath,
    getCurrentUser,
    getAuthHeaders,
    formatCurrency,
    signOut,
    requireLogin
  };
})();
window.ShopAida = ShopAida;
