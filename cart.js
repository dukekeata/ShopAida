/* exported updateQty, removeFromCart */
// Load cart from localStorage and display items with images and prices
const API_BASE = (window.ShopAida && window.ShopAida.API_BASE !== undefined) ? window.ShopAida.API_BASE : '';

function escHtml(str) {
  return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function renderCart() {
  let cart = [];
  try {
    cart = JSON.parse(localStorage.getItem('cart')) || [];
  } catch(e) { cart = []; }
  const cartDiv = document.getElementById('cart');
  const totalDiv = document.getElementById('total');
  cartDiv.innerHTML = '';
  if (cart.length === 0) {
    cartDiv.innerHTML = '<em>No items in cart.</em>';
    totalDiv.textContent = '';
    const checkoutBtn = document.getElementById('checkoutBtn');
    if (checkoutBtn) checkoutBtn.disabled = true;
    updateCartIcon();
    return;
  }
  let total = 0;
  cart.forEach(item => {
    total += item.price * item.qty;
    const div = document.createElement('div');
    div.className = 'cart-item';
    const safeImg = escHtml(item.image || './images/placeholder.svg');
    const safeName = escHtml(item.name);
    const safeId = escHtml(item.id);
    div.innerHTML = `
      <img src="${safeImg}" alt="${safeName}" style="width:60px;height:60px;object-fit:cover;border-radius:8px;margin-right:12px;" onerror="this.onerror=null;this.src='./images/placeholder.svg';" />
      <span style="font-weight:500;">${safeName}</span>
      <span style="margin-left:12px;">
        ${window.ShopAida && window.ShopAida.formatCurrency ? window.ShopAida.formatCurrency(item.price * item.qty) : '₦' + (item.price * item.qty).toLocaleString()}
      </span>
      <input class="cart-quantity" data-cart-id="${safeId}" type="number" min="1" value="${Number(item.qty) || 1}" aria-label="Quantity for ${safeName}" style="width:48px;margin-left:12px;" />
      <button class="remove-cart-item" data-cart-id="${safeId}" type="button" style="margin-left:10px;background:#e53935;color:#fff;border:none;border-radius:4px;padding:4px 10px;cursor:pointer;">Remove</button>
    `;
    cartDiv.appendChild(div);
  });
  totalDiv.textContent = `Subtotal: ${window.ShopAida && window.ShopAida.formatCurrency ? window.ShopAida.formatCurrency(total) : '₦' + total.toLocaleString()}`;
  const checkoutBtn = document.getElementById('checkoutBtn');
  if (checkoutBtn) {
    checkoutBtn.disabled = cart.length === 0;
  }
  updateCartIcon();
} 

function updateQty(id, qty) {
  try {
    const cart = JSON.parse(localStorage.getItem('cart')) || [];
    const quantity = Number.parseInt(qty, 10);
    const item = cart.find(i => String(i.id) === String(id));
    if (!item || !Number.isInteger(quantity) || quantity < 1) {
      throw new Error('Enter a quantity of at least 1.');
    }
    item.qty = quantity;
    localStorage.setItem('cart', JSON.stringify(cart));
    renderCart();
    showCartActionFeedback('Cart quantity updated.');
  } catch (error) {
    showCartActionFeedback(error.message || 'Could not update the cart. Please try again.', true);
    renderCart();
  }
}

function removeFromCart(id) {
  try {
    const cart = JSON.parse(localStorage.getItem('cart')) || [];
    const updatedCart = cart.filter(item => String(item.id) !== String(id));
    if (updatedCart.length === cart.length) throw new Error('That item is no longer in your cart.');
    localStorage.setItem('cart', JSON.stringify(updatedCart));
    renderCart();
    showCartActionFeedback('Item removed from cart.');
  } catch (error) {
    showCartActionFeedback(error.message || 'Could not remove the item. Please try again.', true);
  }
}

function showCartActionFeedback(message, isError = false) {
  const status = document.getElementById('cartActionStatus');
  if (!status) return;
  status.textContent = message;
  status.style.color = isError ? '#c62828' : '#2e7d32';
  status.style.display = 'block';
}

function getCartTotal() {
  let cart = [];
  try { cart = JSON.parse(localStorage.getItem('cart')) || []; } catch(e) { cart = []; }
  const total = cart.reduce((sum, item) => sum + item.price * item.qty, 0);
  return parseFloat(total.toFixed(2));
}

function getCartItems() {
  let cart = [];
  try { cart = JSON.parse(localStorage.getItem('cart')) || []; } catch(e) { cart = []; }
  return cart.map(item => ({
    productId: item.id,
    name: item.name,
    price: item.price,
    quantity: item.qty,
    image: item.image
  }));
}

function getShippingAddress() {
  return {
    firstName: document.getElementById('shipFirst')?.value.trim(),
    lastName: document.getElementById('shipLast')?.value.trim(),
    phone: document.getElementById('shipPhone')?.value.trim(),
    street: document.getElementById('shipStreet')?.value.trim(),
    city: document.getElementById('shipCity')?.value.trim(),
    state: document.getElementById('shipState')?.value.trim(),
    country: document.getElementById('shipCountry')?.value.trim(),
    zipCode: document.getElementById('shipZip')?.value.trim()
  };
}

function validateShippingAddress(address) {
  if (!address.firstName) return 'Please enter a first name.';
  if (address.lastName && address.lastName.length < 2) return 'Last name must be at least 2 characters.';
  if (!address.phone || !/^[\d\s+()-]{10,20}$/.test(address.phone)) return 'Please enter a valid phone number (10-20 characters).';
  if (!address.street || address.street.length < 5) return 'Please enter a street address (at least 5 characters).';
  if (!address.city) return 'Please enter a city.';
  if (!address.state) return 'Please enter a state or region.';
  if (!address.country) return 'Please enter a country.';
  if (!address.zipCode) return 'Please enter a ZIP or postal code.';
  return '';
}

function prefillShippingFromProfile() {
  try {
    const user = JSON.parse(localStorage.getItem('user') || 'null');
    if (!user) return;
    const setIfEmpty = (id, val) => {
      const el = document.getElementById(id);
      if (el && !el.value && val) el.value = val;
    };
    setIfEmpty('shipFirst', user.firstName);
    setIfEmpty('shipLast', user.lastName);
    setIfEmpty('shipPhone', user.phone);
    if (user.address) {
      setIfEmpty('shipStreet', user.address.street);
      setIfEmpty('shipCity', user.address.city);
      setIfEmpty('shipState', user.address.state);
      setIfEmpty('shipCountry', user.address.country);
      setIfEmpty('shipZip', user.address.zipCode);
    }
  } catch (e) { /* ignore */ }
}

function showCheckoutStatus(message, isError = false) {
  const status = document.getElementById('checkoutStatus');
  if (!status) return;
  status.textContent = message || '';
  status.style.color = isError ? '#d32f2f' : '#114b8c';
  status.style.display = message ? 'block' : 'none';
}

async function createOrder(paymentMethod, paymentReference, shippingAddress) {
  const payload = {
    items: getCartItems(),
    amount: getCartTotal(),
    currency: 'NGN',
    paymentMethod,
    paymentReference,
    shippingAddress
  };

  const response = await fetch(`${API_BASE}/api/orders`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders()
    },
    credentials: 'include',
    body: JSON.stringify(payload)
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || 'Could not create order.');
  }
  return data;
}

function clearCart() {
  localStorage.removeItem('cart');
  renderCart();
}

function getAuthHeaders() {
  const token = localStorage.getItem('authToken') || '';
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function updateCartIcon(shouldPulse = false) {
  const icon = document.querySelector('.fa-shopping-cart');
  if (!icon) return;
  let cartArr = [];
  try { cartArr = JSON.parse(localStorage.getItem('cart')) || []; } catch(e) { cartArr = []; }
  const count = cartArr.reduce((sum, item) => sum + (item.qty || 0), 0);
  let badge = document.getElementById('cart-badge');
  if (!badge) {
    badge = document.createElement('span');
    badge.id = 'cart-badge';
    if (icon.parentElement) {
      // ensure parent has relative positioning so absolute badge positions correctly
      if (getComputedStyle(icon.parentElement).position === 'static') {
        icon.parentElement.style.position = 'relative';
      }
      icon.parentElement.appendChild(badge);
    }
  }
  badge.textContent = count > 0 ? count : '';
  
  // Add pulse animation when badge is updated with items added
  if (shouldPulse && count > 0) {
    badge.classList.remove('pulse');
    // Trigger reflow to restart animation
    void badge.offsetWidth;
    badge.classList.add('pulse');
  }
}

function configurePaymentOptions(config = {}) {
  const stripeAvailable = Boolean(config.stripeEnabled && config.stripePublicKey);
  const paystackAvailable = Boolean(config.paystackEnabled && config.paystackPublicKey);
  const paypalAvailable = Boolean(config.paypalEnabled && config.paypalClientId);

  window.STRIPE_PUBLIC_KEY = stripeAvailable ? config.stripePublicKey : '';
  window.PAYSTACK_PUBLIC_KEY = paystackAvailable ? config.paystackPublicKey : '';
  window.PAYSTACK_CURRENCY = config.currency || 'NGN';
  window.PAYPAL_CLIENT_ID = paypalAvailable ? config.paypalClientId : '';

  const stripePanel = document.getElementById('stripe-panel');
  const paystackPanel = document.getElementById('paystack-panel');
  const paypalPanel = document.getElementById('paypal-panel');
  if (stripePanel) stripePanel.style.display = stripeAvailable ? '' : 'none';
  if (paystackPanel) paystackPanel.style.display = paystackAvailable ? '' : 'none';
  if (paypalPanel) paypalPanel.style.display = paypalAvailable ? '' : 'none';

  return stripeAvailable || paystackAvailable || paypalAvailable;
}

async function initCheckout() {
  const checkoutBtn = document.getElementById('checkoutBtn');
  const paymentSection = document.getElementById('payment');
  const paymentMessage = document.getElementById('payment-message');
  if (!checkoutBtn || !paymentSection) return;

  checkoutBtn.addEventListener('click', async (e) => {
    e.preventDefault();
    const user = localStorage.getItem('user');
    if (!user) {
      localStorage.setItem('afterLoginRedirect', 'cart.html');
      window.location.href = 'login.html';
      return;
    }

    prefillShippingFromProfile();

    let hasPaymentMethod = false;
    try {
      const cfgRes = await fetch(`${API_BASE}/api/payments/config`);
      if (!cfgRes.ok) throw new Error('Payment configuration request failed.');
      hasPaymentMethod = configurePaymentOptions(await cfgRes.json());
    } catch (err) {
      console.warn('Could not fetch payment config:', err.message);
      configurePaymentOptions();
    }

    showCheckoutStatus(
      hasPaymentMethod
        ? 'Please enter your shipping details and select a payment option.'
        : 'Online payments are currently unavailable. Please contact the store for assistance.',
      !hasPaymentMethod
    );
    paymentSection.style.display = 'block';
    checkoutBtn.style.display = 'none';
    renderStripePayment();
    renderPaystackButton();
    renderPayPalButtons();
  });

  function showMessage(msg, visible = true) {
    if (!paymentMessage) return;
    paymentMessage.style.display = visible ? 'block' : 'none';
    paymentMessage.textContent = msg;
  }

  // Render PayPal Buttons (only when configured)
  function renderPayPalButtons() {
    const paypalPanel = document.getElementById('paypal-panel');
    const container = document.getElementById('paypal-button-container');
    if (!container) return;
    if (container.children.length > 0) return;

    if (!window.paypal) {
      if (window.PAYPAL_CLIENT_ID) {
        if (paypalPanel) paypalPanel.style.display = 'block';
        const script = document.createElement('script');
        script.src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(window.PAYPAL_CLIENT_ID)}&currency=USD`;
        script.onload = () => renderPayPalButtons();
        document.head.appendChild(script);
      }
      return;
    }

    if (paypalPanel) paypalPanel.style.display = 'block';
    window.paypal.Buttons({
      onClick: function(data, actions) {
        const shippingAddress = getShippingAddress();
        const validationError = validateShippingAddress(shippingAddress);
        if (validationError) {
          showCheckoutStatus(validationError, true);
          return actions.reject();
        }
        return actions.resolve();
      },
      createOrder: async function() {
        const amount = getCartTotal();
        try {
          const res = await fetch(`${API_BASE}/api/payments/paypal/create-order`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...getAuthHeaders()
            },
            credentials: 'include',
            body: JSON.stringify({ amount, currency: 'USD', items: getCartItems() })
          });
          const data = await res.json();
          if (data && data.id) return data.id;
          throw new Error(data.error || 'Failed to create order');
        } catch (err) {
          showMessage('Error creating order: ' + err.message, true);
          throw err;
        }
      },
      onApprove: async function(data) {
        showMessage('Capturing payment...');
        try {
          const shippingAddress = getShippingAddress();
          const res = await fetch(`${API_BASE}/api/payments/paypal/capture-order`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...getAuthHeaders()
            },
            credentials: 'include',
            body: JSON.stringify({ orderID: data.orderID, amount: getCartTotal(), items: getCartItems(), shippingAddress })
          });
          const capture = await res.json();
          if (res.ok && capture && !capture.error) {
            const amount = getCartTotal();
            try {
              const order = capture.order || await createOrder('paypal', data.orderID, shippingAddress);
              showMessage('Payment successful! Your order has been recorded.', false);
              clearCart();
              setTimeout(() => {
                window.location.href = `order-success.html?orderId=${encodeURIComponent(order._id || order.id)}&amount=${encodeURIComponent(amount)}&status=completed&reference=${encodeURIComponent(data.orderID)}`;
              }, 1200);
            } catch (orderErr) {
              showMessage('Payment completed, but order save failed: ' + orderErr.message, true);
            }
          } else {
            showMessage('Payment failed: ' + (capture.error || 'Unknown error'), true);
          }
        } catch (err) {
          showMessage('Capture error: ' + err.message, true);
        }
      },
      onError: function(err) {
        showMessage('Payment error: ' + (err && err.message ? err.message : err), true);
      }
    }).render('#paypal-button-container');
  }

  // Render Stripe Payment
  function renderStripePayment() {
    const btn = document.getElementById('stripePayBtn');
    const msg = document.getElementById('stripe-message');
    if (!btn) return;
    if (btn.getAttribute('data-bound') === 'true') return;
    btn.setAttribute('data-bound', 'true');

    if (!window.STRIPE_PUBLIC_KEY) {
      if (msg) msg.textContent = 'Stripe public key not configured.';
      return;
    }
    if (!window.Stripe) {
      if (msg) msg.textContent = 'Stripe SDK not loaded. Please refresh.';
      return;
    }

    const stripe = window.Stripe(window.STRIPE_PUBLIC_KEY);
    const elements = stripe.elements();
    const style = {
      base: {
        color: '#32325d',
        fontFamily: '"Helvetica Neue", Helvetica, sans-serif',
        fontSmoothing: 'antialiased',
        fontSize: '16px',
        '::placeholder': {
          color: '#aab7c4'
        }
      },
      invalid: {
        color: '#fa755a',
        iconColor: '#fa755a'
      }
    };
    const cardElement = elements.create('card', {style});
    
    // Check if the DOM element exists before mounting
    const cardMountNode = document.getElementById('stripe-card-element');
    if (!cardMountNode) return;
    
    // Check if already mounted (Stripe element handles this, but avoids duplicate mounts)
    if (cardMountNode.hasChildNodes()) {
      cardElement.unmount();
    }
    cardElement.mount('#stripe-card-element');

    cardElement.on('change', function(event) {
      if (event.error) {
        if (msg) msg.textContent = event.error.message;
      } else {
        if (msg) msg.textContent = '';
      }
    });

    btn.addEventListener('click', async () => {
      const total = getCartTotal();
      if (!total || total <= 0) {
        if (msg) msg.textContent = 'Your cart is empty.';
        return;
      }

      const shippingAddress = getShippingAddress();
      const validationError = validateShippingAddress(shippingAddress);
      if (validationError) {
        if (msg) msg.textContent = validationError;
        showCheckoutStatus(validationError, true);
        return;
      }

      if (msg) msg.textContent = 'Processing...';
      btn.disabled = true;

      try {
        const res = await fetch(`${API_BASE}/api/payments/stripe/create-payment-intent`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders()
          },
          credentials: 'include',
          body: JSON.stringify({
            amount: total,
            currency: 'NGN',
            items: getCartItems()
          })
        });

        const data = await res.json();
        if (!res.ok || !data.clientSecret) {
          throw new Error(data.error || 'Failed to initialize Stripe payment');
        }

        const { error, paymentIntent } = await stripe.confirmCardPayment(data.clientSecret, {
          payment_method: {
            card: cardElement,
            billing_details: {
              name: `${shippingAddress.firstName} ${shippingAddress.lastName}`.trim(),
              email: JSON.parse(localStorage.getItem('user') || '{}').email,
              phone: shippingAddress.phone,
              address: {
                line1: shippingAddress.street,
                city: shippingAddress.city,
                state: shippingAddress.state,
                country: shippingAddress.country,
                postal_code: shippingAddress.zipCode
              }
            }
          }
        });

        if (error) {
          if (msg) msg.textContent = error.message;
          btn.disabled = false;
        } else if (paymentIntent && paymentIntent.status === 'succeeded') {
          if (msg) msg.textContent = 'Payment successful! Creating order...';
          
          try {
            const order = await createOrder('stripe', paymentIntent.id, shippingAddress);
            showCheckoutStatus('Payment and order confirmed. Redirecting...', false);
            clearCart();
            setTimeout(() => { 
                window.location.href = `order-success.html?orderId=${encodeURIComponent(order._id || order.id)}&amount=${encodeURIComponent(total.toFixed(2))}&status=completed&reference=${encodeURIComponent(paymentIntent.id)}`; 
            }, 1400);
          } catch (orderErr) {
            if (msg) msg.textContent = 'Payment completed, but order save failed: ' + orderErr.message;
            btn.disabled = false;
          }
        }
      } catch (err) {
        if (msg) msg.textContent = `Stripe error: ${err.message}`;
        btn.disabled = false;
      }
    });
  }

  // Render Paystack Button
  function renderPaystackButton() {
    const btn = document.getElementById('paystackBtn');
    const msg = document.getElementById('paystack-message');
    if (!btn) return;
    if (btn.getAttribute('data-bound') === 'true') return;
    btn.setAttribute('data-bound', 'true');

    btn.addEventListener('click', async () => {
      const shippingAddress = getShippingAddress();
      const validationError = validateShippingAddress(shippingAddress);
      if (validationError) {
        if (msg) msg.textContent = validationError;
        showCheckoutStatus(validationError, true);
        return;
      }

      const publicKey = window.PAYSTACK_PUBLIC_KEY || '';
      const currency = window.PAYSTACK_CURRENCY || 'NGN';
      if (!publicKey) {
        if (msg) msg.textContent = 'Paystack is not configured on this store yet.';
        return;
      }
      if (!window.PaystackPop) {
        if (msg) msg.textContent = 'Paystack SDK not loaded. Please refresh.';
        return;
      }

      const total = getCartTotal();
      if (!total || total <= 0) {
        if (msg) msg.textContent = 'Your cart is empty.';
        return;
      }

      let email = '';
      try {
        const userObj = JSON.parse(localStorage.getItem('user') || '{}');
        email = userObj.email || '';
      } catch (e) { /* ignore */ }
      if (!email) {
        email = prompt('Enter your email for receipt:') || '';
      }
      if (!email) {
        if (msg) msg.textContent = 'Email is required for Paystack.';
        return;
      }

      if (msg) msg.textContent = 'Initializing Paystack…';

      try {
        const initRes = await fetch(`${API_BASE}/api/payments/paystack/initialize`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders()
          },
          credentials: 'include',
          body: JSON.stringify({
            amount: total,
            currency,
            metadata: {
              items: getCartItems(),
              shippingAddress,
              cartTotal: total.toFixed(2)
            }
          })
        });

        const initData = await initRes.json();
        if (!initRes.ok || !initData.data || !initData.data.access_code) {
          throw new Error(initData.error || 'Failed to initialize Paystack');
        }

        if (msg) msg.textContent = 'Opening Paystack…';

        const handler = window.PaystackPop.setup({
          key: publicKey,
          email,
          access_code: initData.data.access_code,
          callback: function(response) {
            if (msg) msg.textContent = 'Payment successful! Verifying…';
            verifyPaystackPayment(response.reference);
          },
          onClose: function() {
            if (msg) msg.textContent = 'Payment cancelled.';
          }
        });
        handler.openIframe();
      } catch (err) {
        if (msg) msg.textContent = `Paystack error: ${err.message}`;
      }
    });
  }

  async function verifyPaystackPayment(reference) {
    const msg = document.getElementById('paystack-message');
    try {
      const res = await fetch(`${API_BASE}/api/payments/paystack/verify/${reference}`, {
        headers: {
          ...getAuthHeaders()
        },
        credentials: 'include'
      });
      const data = await res.json();
      if (res.ok && data.data && data.data.status === 'success') {
        if (msg) msg.textContent = 'Payment successful! Thank you.';
        const amount = getCartTotal();
        const shippingAddress = getShippingAddress();
        try {
          const order = await createOrder('paystack', reference, shippingAddress);
          showCheckoutStatus('Payment and order confirmed. Redirecting...', false);
          clearCart();
          setTimeout(() => { window.location.href = `order-success.html?orderId=${encodeURIComponent(order._id || order.id)}&amount=${encodeURIComponent(amount)}&status=completed&reference=${encodeURIComponent(reference)}`; }, 1400);
        } catch (orderErr) {
          if (msg) msg.textContent = 'Payment completed, but order save failed: ' + orderErr.message;
        }
      } else {
        if (msg) msg.textContent = 'Payment verification failed. Please contact support.';
      }
    } catch (err) {
      if (msg) msg.textContent = `Verification error: ${err.message}`;
    }
  }
}

window.updateQty = updateQty;
window.removeFromCart = removeFromCart;

document.addEventListener('DOMContentLoaded', function() {
  const cartContainer = document.getElementById('cart');
  if (cartContainer) {
    cartContainer.addEventListener('change', event => {
      const input = event.target.closest('.cart-quantity');
      if (input) updateQty(input.dataset.cartId, input.value);
    });
    cartContainer.addEventListener('click', event => {
      const button = event.target.closest('.remove-cart-item');
      if (button) removeFromCart(button.dataset.cartId);
    });
    cartContainer.addEventListener('error', event => {
      const image = event.target;
      if (image instanceof HTMLImageElement && image.dataset.fallbackSrc) {
        image.src = image.dataset.fallbackSrc;
        delete image.dataset.fallbackSrc;
      }
    }, true);
  }
  renderCart();
  initCheckout();
});
