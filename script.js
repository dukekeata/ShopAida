/* exported addToCart, removeFromCart, renderCategoryProducts */
// Load products from products.json
let products = [];
let cart = [];
let currentCategory = null;
let currentSubcategory = null;

// small helper to generate url-safe slugs for product pages
function slugify(text) {
  return String(text).toLowerCase().replace(/\s+/g,'-').replace(/[^a-z0-9-]/g,'').replace(/-+/g,'-').replace(/(^-|-$)/g,'');
}

function getRootPath() {
  const p = window.location.pathname || '';
  if (/\/category\/[^/]+\/[^/]+/.test(p)) {
    return '../../';
  }
  if (p.includes('/category/') || p.includes('/product/')) {
    return '../';
  }
  return './';
}

function escapeHtml(str) {
  return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function getProductUrl(product) {
  const slug = slugify(product.name || 'product');
  if (product.metadata && product.metadata.originalId) {
    return getRootPath() + `product/${product.metadata.originalId}-${slug}.html`;
  }
  if (/^\d+$/.test(String(product.id))) {
    return getRootPath() + `product/${product.id}-${slug}.html`;
  }
  return getRootPath() + `product.html?id=${encodeURIComponent(product._id || product.id)}`;
}

const categoryImages = {
  "Hairs": "https://images.unsplash.com/photo-1515378791036-0648a3ef77b2?auto=format&fit=crop&w=900&q=80",
  "Fragrances": "https://images.unsplash.com/photo-1490367532201-b9bc1dc483f6?auto=format&fit=crop&w=900&q=80",
  "Body Care": "https://images.unsplash.com/photo-1588405748880-12d1d2a59f75?auto=format&fit=crop&w=900&q=80"
};


// Load products from products.json
async function loadProducts() {
  try {
    const spinner = document.getElementById('loading-spinner');
    const loadingMessage = document.getElementById('loading-message');
    const grid = document.getElementById('products-grid');
    if (spinner) {
      spinner.style.display = 'block';
      spinner.setAttribute('aria-busy', 'true');
      spinner.setAttribute('aria-hidden', 'false');
    }
    if (loadingMessage) loadingMessage.textContent = 'Loading products...';
    if (grid) grid.style.display = 'none';
    const apiBase = window.ShopAida ? window.ShopAida.API_BASE : '';
    const res = await fetch(`${apiBase}/api/products?limit=100`);
    const data = await res.json();
    products = Array.isArray(data) ? data : (data.products || []);
    products = products.map(p => ({...p, id: (p.metadata && p.metadata.originalId) ? p.metadata.originalId : (p._id || p.id), image: (p.images && p.images.length ? p.images[0] : (p.image || '')), subcategory: p.subcategory || (p.tags && p.tags.length ? p.tags[0] : null) }));
    if (spinner) {
      spinner.style.display = 'none';
      spinner.setAttribute('aria-busy', 'false');
      spinner.setAttribute('aria-hidden', 'true');
    }
    if (grid) {
      grid.style.display = 'grid';
      if (!grid.hasAttribute('data-custom-render')) {
        renderProducts();
      }
    }
    // render categories and segments after products load
    renderCategories();
    renderNewArrivalsGrid();
    // render the homepage carousels (new / discounts / featured / seasonal)
    renderHomeCarousels();
    if (loadingMessage) {
      loadingMessage.textContent = 'Products loaded';
      setTimeout(() => { if (loadingMessage) loadingMessage.textContent = ''; }, 800);
    }
  } catch (err) {
    const spinner = document.getElementById('loading-spinner');
    const loadingMessage = document.getElementById('loading-message');
    const grid = document.getElementById('products-grid');
    if (spinner) {
      spinner.style.display = 'none';
      spinner.setAttribute('aria-busy', 'false');
      spinner.setAttribute('aria-hidden', 'true');
    }
    if (loadingMessage) loadingMessage.textContent = 'Failed to load products.';
    if (grid) grid.innerHTML = `
      <div class="empty-state" style="grid-column:1/-1;color:#c62828;">
        <p style="margin:0 0 12px;">Products could not be loaded. Please try again.</p>
        <button type="button" id="retry-products" class="primary-btn">Retry</button>
      </div>
    `;
    document.getElementById('retry-products')?.addEventListener('click', loadProducts);
  }
}

// Render categories / segments for filtering
function renderCategories() {
  const container = document.getElementById('categories-container');
  if (!container) return;
  container.innerHTML = '';
  const map = {};
  products.forEach(p => {
    const c = p.category || 'Other';
    const s = p.subcategory || null;
    if (!map[c]) map[c] = new Set();
    if (s) map[c].add(s);
  });
  // 'All' button
  const allBtn = document.createElement('button');
  allBtn.textContent = 'All';
  allBtn.className = 'cat-btn';
  allBtn.classList.add('active');
  allBtn.dataset.categoryFilter = '';
  container.appendChild(allBtn);

  if (!container.dataset.filterListenerBound) {
    container.addEventListener('click', event => {
      const button = event.target.closest('button[data-category-filter]');
      if (!button || !container.contains(button)) return;
      setCategoryFilter(button.dataset.categoryFilter || null, button.dataset.subcategoryFilter || null);
    });
    container.dataset.filterListenerBound = 'true';
  }

  // populate category select in header (marketplace-style)
  const catSelect = document.getElementById('category-select');
  if (catSelect) {
    catSelect.innerHTML = '<option value="">All Categories</option>';
    Object.keys(map).forEach(category => {
      const opt = document.createElement('option');
      opt.value = category;
      opt.textContent = category;
      catSelect.appendChild(opt);
    });
    if (!catSelect.dataset.filterListenerBound) {
      catSelect.addEventListener('change', () => {
        const selectedCategory = catSelect.value || null;
        setCategoryFilter(selectedCategory, null);
        updateCategoryButtons(selectedCategory, null);
      });
      catSelect.dataset.filterListenerBound = 'true';
    }
  }

  Object.keys(map).forEach(category => {
    const catBtn = document.createElement('button');
    catBtn.textContent = category;
    catBtn.title = category;
    catBtn.className = 'cat-btn';
    catBtn.dataset.categoryFilter = category;
    container.appendChild(catBtn);

    // add small subcategory buttons
    map[category].forEach(sub => {
      if (!sub) return;
      const subBtn = document.createElement('button');
      // handle different separator types (em-dash or hyphen)
      const cleanSub = String(sub).replace(category + ' — ', '').replace(category + ' - ', '');
      subBtn.textContent = cleanSub;
      subBtn.className = 'sub-btn';
      subBtn.dataset.categoryFilter = category;
      subBtn.dataset.subcategoryFilter = sub;
      subBtn.hidden = window.matchMedia('(max-width: 600px)').matches;
      container.appendChild(subBtn);
    });
  });

  updateCategoryButtons(currentCategory, currentSubcategory);

  // Render clickable category image gallery (if present on page)
  const gallery = document.getElementById('category-gallery');
  if (gallery) {
    gallery.innerHTML = '';
    Object.keys(map).forEach(category => {
      const imgSrc = categoryImages[category] || (products.find(p => p.category === category)?.image) || '';
      const a = document.createElement('a');
      a.href = '#products';
      a.className = 'category-card';
      a.dataset.categoryFilter = category;
      const safeImgSrc = escapeHtml(imgSrc.startsWith('http') || imgSrc.startsWith('/') ? imgSrc : getRootPath() + imgSrc);
      a.innerHTML = `<img src="${safeImgSrc}" alt="${escapeHtml(category)}" loading="lazy" onerror="this.onerror=null;this.src='${getRootPath()}images/placeholder.svg';" /><div class="category-label">${escapeHtml(category)}</div>`;
      gallery.appendChild(a);
    });

    if (!gallery.dataset.categoryListenerBound) {
      gallery.addEventListener('click', event => {
        const card = event.target.closest('.category-card[data-category-filter]');
        if (!card) return;
        event.preventDefault();
        setCategoryFilter(card.dataset.categoryFilter, null);
        document.getElementById('products')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      gallery.dataset.categoryListenerBound = 'true';
    }
  }
}

function getFilteredProducts() {
  const searchInput = document.getElementById('search-input');
  const priceMin = document.getElementById('price-min');
  const priceMax = document.getElementById('price-max');
  const sortSelect = document.getElementById('sort-select');

  let filtered = products.slice();
  if (currentCategory) filtered = filtered.filter(p => p.category === currentCategory);
  if (currentSubcategory) filtered = filtered.filter(p => p.subcategory === currentSubcategory);

  const q = searchInput?.value.trim().toLowerCase() || '';
  if (q) filtered = filtered.filter(p => {
    const tags = Array.isArray(p.tags) ? p.tags.join(' ') : '';
    const searchable = [p.name, p.description, p.category, p.subcategory, tags].filter(Boolean).join(' ').toLowerCase();
    return searchable.includes(q);
  });

  const min = parseFloat(priceMin?.value);
  const max = parseFloat(priceMax?.value);
  if (!isNaN(min)) filtered = filtered.filter(p => p.price >= min);
  if (!isNaN(max)) filtered = filtered.filter(p => p.price <= max);

  const sort = sortSelect?.value;
  if (sort === 'price-asc') filtered.sort((a, b) => a.price - b.price);
  else if (sort === 'price-desc') filtered.sort((a, b) => b.price - a.price);
  else if (sort === 'name-asc') filtered.sort((a, b) => a.name.localeCompare(b.name));
  else if (sort === 'name-desc') filtered.sort((a, b) => b.name.localeCompare(a.name));

  return filtered;
}

function applyFilters() {
  renderProducts(getFilteredProducts());
}

function setCategoryFilter(category, subcategory) {
  currentCategory = category;
  currentSubcategory = subcategory;
  
  // Update category buttons with proper active state
  updateCategoryButtons(category, subcategory);
  
  // Sync header dropdown with selected category
  const catSelect = document.getElementById('category-select');
  if (catSelect) {
    catSelect.value = category || '';
  }
  
  // highlight category cards
  const cards = document.querySelectorAll('.category-card');
  cards.forEach(c => {
    const label = c.querySelector('.category-label')?.textContent || '';
    c.classList.toggle('active', label === category);
  });
  applyFilters();
}

function updateCategoryButtons(category, subcategory) {
  const buttons = document.querySelectorAll('#categories-container button');
  buttons.forEach(b => {
    if (b.classList.contains('sub-btn')) {
      b.hidden = window.matchMedia('(max-width: 600px)').matches && (!category || b.dataset.categoryFilter !== category);
    }
    const btnText = b.textContent.trim();
    const isAllBtn = btnText === 'All';
    const isActive = isAllBtn ? !category : (btnText === category || btnText === (subcategory ? subcategory.replace(category + ' — ', '') : ''));
    
    if (isActive) {
      b.classList.add('active');
    } else {
      b.classList.remove('active');
    }
  });
}

function createProductCard(product) {
  try {
    const productCard = document.createElement('div');
    productCard.className = 'product-card';
    const productUrl = getProductUrl(product);

    // Fallback image handling
    const imgSrc = product.image ? (product.image.startsWith('http') ? product.image : getRootPath() + product.image) : getRootPath() + 'images/placeholder.svg';
    const safeName = escapeHtml(product.name || 'Product');
    const safeSub = escapeHtml(product.subcategory || product.category || '');
    const safeId = escapeHtml(product.id);
    const outOfStock = Number(product.stock) === 0;

    productCard.innerHTML = `
      <a href="${productUrl}">
        <img src="${escapeHtml(imgSrc)}" alt="${safeName}" class="product-img-frame" loading="lazy" onerror="this.onerror=null;this.src='${getRootPath()}images/placeholder.svg';" />
      </a>
      <div class="product-name"><a href="${productUrl}">${safeName}</a></div>
      <div class="product-sub">${safeSub}</div>
      <div class="product-price">${window.ShopAida && window.ShopAida.formatCurrency ? window.ShopAida.formatCurrency(product.price) : '₦' + product.price}</div>
      <div class="product-actions">
        ${outOfStock
          ? '<button class="add-btn" type="button" disabled>Out of stock</button>'
          : `<button class="add-btn" type="button" data-product-id="${safeId}">Add</button>`}
        <a class="view-btn" href="${productUrl}">View</a>
      </div>
    `;
    return productCard;
  } catch (err) {
    console.error('Error creating product card:', err, product);
    return null;
  }
}

// Render products in grid format for category pages
function renderCategoryProducts(list = products) {
  const grid = document.getElementById('products-grid');
  if (!grid) return;
  grid.innerHTML = '';
  const items = (list && list.length) ? list : [];
  if (items.length === 0) {
    grid.innerHTML = '<div style="text-align:center;color:#666;width:100%;padding:24px;">No products found in this category.</div>';
    return;
  }
  items.forEach(product => {
    const card = createProductCard(product);
    if (card) grid.appendChild(card);
  });
}

// Render products on index page
function renderProducts(list = products) {
  console.log('renderProducts: starting, list length=', list && list.length);
  try {
    const grid = document.getElementById('products-grid');
    if (!grid) {
      console.warn('renderProducts: products-grid element not found');
      return;
    }
    grid.innerHTML = '';
    const items = (list && list.length) ? list : [];
    if (items.length === 0) {
      console.log('renderProducts: items length is 0');
      grid.innerHTML = '<div style="text-align:center;color:#666;width:100%;padding:24px;grid-column:1/-1;">No products match your filters.</div>';
      return;
    }
    console.log('renderProducts: items count=', items.length);
    items.forEach((product, idx) => {
      const card = createProductCard(product);
      if (card) {
        grid.appendChild(card);
      } else {
        console.warn('renderProducts: failed to create card for index', idx, product);
      }
    });
    console.log('renderProducts: finished, grid child count=', grid.children.length);
  } catch (err) {
    console.error('renderProducts: fatal error:', err);
  }
}

// Build a carousel element for an arbitrary list of products (reusable)
function renderNewArrivalsGrid() {
  const grid = document.getElementById('new-arrivals-grid');
  if (!grid) return;
  if (!products || !products.length) {
    grid.innerHTML = '<div class="empty-state">No new arrivals are available right now. Please check back soon.</div>';
    return;
  }
  const newest = products.slice().sort((a, b) => String(b.createdAt || b._id || b.id).localeCompare(String(a.createdAt || a._id || a.id))).slice(0, 10);
  grid.innerHTML = '';

  if (!newest.length) {
    grid.innerHTML = '<div class="empty-state">No new arrivals are available right now. Please check back soon.</div>';
    return;
  }

  newest.forEach(product => {
    const productUrl = getProductUrl(product);
    const card = document.createElement('a');
    card.className = 'new-arrival-card';
    card.href = productUrl;
    const imgSrc = (product.image && (product.image.startsWith('http://') || product.image.startsWith('https://'))) ? product.image : (getRootPath() + (product.image || 'images/placeholder.svg'));
    card.innerHTML = `
      <img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(product.name)}" loading="lazy" onerror="this.onerror=null;this.src='${getRootPath()}images/placeholder.svg';" />
      <div class="new-arrival-copy">
        <div class="new-arrival-name">${escapeHtml(product.name)}</div>
        <div class="new-arrival-meta">${escapeHtml(product.category || 'New')} · ${window.ShopAida && window.ShopAida.formatCurrency ? window.ShopAida.formatCurrency(product.price) : '₦' + product.price}</div>
      </div>
    `;
    grid.appendChild(card);
  });
}

function buildCarousel(items, opts = {}) {
  const autoplay = !!opts.autoplay;
  const interval = opts.interval || 4000;

  const carousel = document.createElement('div');
  carousel.className = 'carousel' + (autoplay ? ' autoplay' : '');

  const track = document.createElement('div');
  track.className = 'carousel-track';
  track.setAttribute('role', 'list');

  items.forEach(product => {
    const slide = document.createElement('div');
    slide.className = 'carousel-slide';
    const productUrl = getProductUrl(product);
    const imgSrc = (product.image && (product.image.startsWith('http://') || product.image.startsWith('https://'))) ? product.image : (getRootPath() + (product.image || 'images/placeholder.svg'));
    const safeName = escapeHtml(product.name);
    const outOfStock = Number(product.stock) === 0;
    slide.innerHTML = `
      <div class="product-card" role="listitem" tabindex="0">
        <a href="${productUrl}"><img src="${escapeHtml(imgSrc)}" alt="${safeName}" class="product-img-frame" loading="lazy" onerror="this.onerror=null;this.src='${getRootPath()}images/placeholder.svg';" /></a>
        <div class="product-name"><a href="${productUrl}">${safeName}</a></div>
        <div class="product-sub">${escapeHtml(product.category || '')}</div>
        <div class="product-price">${window.ShopAida && window.ShopAida.formatCurrency ? window.ShopAida.formatCurrency(product.price) : '₦' + product.price}</div>
        <div class="product-actions">
          ${outOfStock
            ? '<button class="add-btn" type="button" disabled>Out of stock</button>'
            : `<button class="add-btn" type="button" data-product-id="${escapeHtml(product.id)}">Add</button>`}
          <a class="view-btn" href="${productUrl}">View</a>
        </div>
      </div>
    `;
    track.appendChild(slide);
  });

  const prev = document.createElement('button');
  prev.className = 'carousel-button prev';
  prev.innerHTML = '&#9664;';
  prev.setAttribute('aria-label', 'Previous');
  prev.onclick = () => { track.scrollBy({ left: -Math.round(track.clientWidth * 0.8), behavior: 'smooth' }); };

  const next = document.createElement('button');
  next.className = 'carousel-button next';
  next.innerHTML = '&#9654;';
  next.setAttribute('aria-label', 'Next');
  next.onclick = () => { track.scrollBy({ left: Math.round(track.clientWidth * 0.8), behavior: 'smooth' }); };

  // indicators
  const indicators = document.createElement('div');
  indicators.className = 'carousel-indicators';

  // helper debounce
  const debounceLocal = (fn, wait = 100) => { let t; return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), wait); }; };

  function updateActiveIndicator() {
    const slides = Array.from(track.querySelectorAll('.carousel-slide'));
    if (!slides.length) return;
    const scrollLeft = track.scrollLeft;
    let nearestIndex = 0;
    let nearestDist = Infinity;
    slides.forEach((s, i) => {
      const dist = Math.abs(s.offsetLeft - scrollLeft);
      if (dist < nearestDist) { nearestDist = dist; nearestIndex = i; }
    });
    const dots = Array.from(indicators.children);
    dots.forEach((d, i) => d.classList.toggle('active', i === nearestIndex));
  }

  // autoplay controls
  let timer = null;
  let paused = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function startAutoplay() {
    if (!autoplay || paused) return;
    stopAutoplay();
    timer = setInterval(() => { next.click(); }, interval);
    carousel._autoplayTimer = timer;
  }
  function stopAutoplay() { if (timer) { clearInterval(timer); timer = null; carousel._autoplayTimer = null; } }

  const pauseButton = document.createElement('button');
  pauseButton.type = 'button';
  pauseButton.className = 'carousel-pause';
  pauseButton.setAttribute('aria-label', paused ? 'Start carousel' : 'Pause carousel');
  pauseButton.textContent = paused ? 'Play' : 'Pause';
  pauseButton.addEventListener('click', () => {
    paused = !paused;
    pauseButton.textContent = paused ? 'Play' : 'Pause';
    pauseButton.setAttribute('aria-label', paused ? 'Start carousel' : 'Pause carousel');
    if (paused) stopAutoplay(); else startAutoplay();
  });

  // wire scroll updates to indicators
  track.addEventListener('scroll', debounceLocal(updateActiveIndicator, 120));

  carousel.appendChild(track);
  carousel.appendChild(prev);
  carousel.appendChild(next);
  carousel.appendChild(indicators);
  carousel.appendChild(pauseButton);

  // create dots AFTER slides exist so we can measure them
  const slides = Array.from(track.querySelectorAll('.carousel-slide'));
  slides.forEach((s, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('aria-label', `Slide ${i+1}`);
    btn.onclick = () => { track.scrollTo({ left: s.offsetLeft, behavior: 'smooth' }); };
    indicators.appendChild(btn);
  });

  // initial active dot update
  setTimeout(updateActiveIndicator, 60);

  // pause/resume on hover & focus
  carousel.addEventListener('mouseenter', stopAutoplay);
  carousel.addEventListener('mouseleave', startAutoplay);
  carousel.addEventListener('focusin', stopAutoplay);
  carousel.addEventListener('focusout', startAutoplay);

  // keyboard support
  carousel.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') next.click();
    if (e.key === 'ArrowLeft') prev.click();
  });

  // start autoplay if requested
  startAutoplay();

  return carousel;
}

// Render homepage carousels for New / Discounts / Featured / Seasonal
function renderHomeCarousels() {
  try {
    const newEl = document.getElementById('carousel-new');
    const discEl = document.getElementById('carousel-discounts');
    const featEl = document.getElementById('carousel-featured');
    const seasEl = document.getElementById('carousel-seasonal');
    if (!newEl && !discEl && !featEl && !seasEl) return;
    if (!products || !products.length) return;

    // New products (most recent)
    const newProducts = products.slice().sort((a,b) => String(b.createdAt || b._id || b.id).localeCompare(String(a.createdAt || a._id || a.id))).slice(0,10);
    try {
      if (newEl) { newEl.innerHTML = ''; newEl.appendChild(buildCarousel(newProducts, { autoplay: true, interval: 3500 })); newEl.insertAdjacentHTML('beforeend', `<div class="carousel-status">${newProducts.length} new products</div>`); }

      // Discounts / Value picks (sorted by price ascending)
      const discounts = products.slice().sort((a,b) => a.price - b.price).slice(0,10);
      if (discEl) { discEl.innerHTML = ''; if (discounts.length) { discEl.appendChild(buildCarousel(discounts, { autoplay: true, interval: 4200 })); discEl.insertAdjacentHTML('beforeend', `<div class="carousel-status">${discounts.length} special offer items</div>`);} else discEl.innerHTML = '<div class="empty-state"><i class="fas fa-tag" style="color:var(--muted);font-size:2.5rem;margin-bottom:12px;opacity:0.5;"></i><p style="color:var(--muted);font-size:1rem;margin:12px 0 0 0;">No discounts available at the moment.</p></div>' ; }

      // Featured collections (curated set matching string or originalId)
      const featuredIds = [13,14,15,1,5,12,9,11];
      const featured = products.filter(p => featuredIds.some(fid => String(p.id) === String(fid) || String(p._id) === String(fid) || String(p.metadata?.originalId) === String(fid))).slice(0,10);
      const featuredList = featured.length ? featured : products.slice(0, 8);
      if (featEl) { featEl.innerHTML = ''; featEl.appendChild(buildCarousel(featuredList, { autoplay: true, interval: 3800 })); featEl.insertAdjacentHTML('beforeend', `<div class="carousel-status">${featuredList.length} featured items</div>`); }

      // Seasonal campaigns (candles, diffusers, body mists, fragrance)
      const seasonal = products.filter(p => /candle|diffuser|body mist|mist|fragrance/i.test((p.subcategory || '') + ' ' + (p.category || '') + ' ' + (p.name || '')) ).slice(0,10);
      const seasonalList = seasonal.length ? seasonal : products.slice(0, 8);
      if (seasEl) { seasEl.innerHTML = ''; if (seasonalList.length) { seasEl.appendChild(buildCarousel(seasonalList, { autoplay: true, interval: 4600 })); seasEl.insertAdjacentHTML('beforeend', `<div class="carousel-status">${seasonalList.length} seasonal items</div>`);} else seasEl.innerHTML = '<div class="empty-state"><i class="fas fa-snowflake" style="color:var(--muted);font-size:2.5rem;margin-bottom:12px;opacity:0.5;"></i><p style="color:var(--muted);font-size:1rem;margin:12px 0 0 0;">No seasonal items currently available.</p></div>' ; }
    } catch (err) {
      console.warn('renderHomeCarousels error', err);
      if (newEl) newEl.insertAdjacentHTML('beforeend', `<div class="carousel-status">Error: ${String(err.message || err)}</div>`);
    }
  } catch (err) {
    console.warn('renderHomeCarousels error', err);
  }
}

// Add product to cart (robust across product pages where `products` may not be loaded)
function addToCart(id, button) {
  try {
    let itemData = (Array.isArray(products) && products.find(p => String(p.id) === String(id))) || null;
    if (!itemData && window.__product && String(window.__product.id) === String(id)) {
      itemData = window.__product;
    }

    if (!itemData) {
      const name = document.querySelector('main h1')?.textContent.trim();
      const priceText = document.querySelector('main [style*="font-weight:700"]')?.textContent.replace(/[^0-9.]/g, '');
      const image = document.querySelector('main img')?.src || '';
      itemData = { id, name, price: Number(priceText), image };
    }

    if (!id || !itemData.name || !Number.isFinite(Number(itemData.price)) || Number(itemData.price) <= 0) {
      throw new Error('Product details are unavailable. Please refresh and try again.');
    }

    const storedCart = JSON.parse(localStorage.getItem('cart') || '[]');
    if (!Array.isArray(storedCart)) throw new Error('Your cart could not be read. Please refresh and try again.');
    const cartItem = storedCart.find(item => String(item.id) === String(id));
    if (cartItem) {
      cartItem.qty = (Number(cartItem.qty) || 0) + 1;
    } else {
      storedCart.push({
        id: itemData.id,
        name: itemData.name,
        price: Number(itemData.price),
        image: itemData.image || '',
        qty: 1
      });
    }

    localStorage.setItem('cart', JSON.stringify(storedCart));
    cart = storedCart;
    updateCartIcon(true);
    showCartConfirm('Added to cart!');
    if (button) showButtonFeedback(button, 'Added');
    return true;
  } catch (error) {
    console.error('Could not add product to cart:', error);
    showCartConfirm(error.message || 'Could not add item to cart. Please try again.', true);
    if (button) showButtonFeedback(button, 'Try again');
    return false;
  }
}

function showButtonFeedback(button, message) {
  const originalText = button.dataset.originalText || button.textContent;
  button.dataset.originalText = originalText;
  button.textContent = message;
  button.disabled = true;
  setTimeout(() => {
    button.textContent = originalText;
    button.disabled = false;
  }, 1400);
}

function showCartConfirm(message, isError = false) {
  let confirmDiv = document.getElementById('cart-confirm');
  if (!confirmDiv) {
    confirmDiv = document.createElement('div');
    confirmDiv.id = 'cart-confirm';
    confirmDiv.setAttribute('role', 'status');
    confirmDiv.setAttribute('aria-live', 'polite');
    confirmDiv.style.cssText = 'display:block;position:fixed;top:24px;right:24px;background:var(--primary);color:#fff;padding:12px 24px;border-radius:8px;box-shadow:0 2px 8px rgba(0,0,0,0.12);z-index:999;font-size:1.05em;';
    document.body.appendChild(confirmDiv);
  }
  confirmDiv.textContent = message;
  confirmDiv.style.background = isError ? 'var(--danger)' : 'var(--primary)';
  confirmDiv.style.display = 'block';
  confirmDiv.setAttribute('role', isError ? 'alert' : 'status');
  confirmDiv.setAttribute('aria-live', isError ? 'assertive' : 'polite');
  clearTimeout(confirmDiv.hideTimer);
  confirmDiv.hideTimer = setTimeout(() => { confirmDiv.style.display = 'none'; }, 1800);
}


// Remove product from cart
function removeFromCart(id) {
  cart = cart.filter(item => String(item.id) !== String(id));
  localStorage.setItem('cart', JSON.stringify(cart));
  updateCartIcon();
  renderCart();
}

// Render cart on cart.html
function renderCart() {
  const cartDiv = document.getElementById('cart');
  if (!cartDiv) return; // Only render on cart page
  cartDiv.innerHTML = '';
  if (cart.length === 0) {
    cartDiv.innerHTML = '<em>No items in cart.</em>';
    document.getElementById('total').textContent = '';
    return;
  }
  cart.forEach(item => {
    const div = document.createElement('div');
    div.className = 'cart-item';
    div.innerHTML = `
      <img src="${getRootPath()}${item.image}" alt="${item.name}" class="product-img-frame" style="width:60px;height:60px;object-fit:cover;border-radius:8px;margin-right:12px;" />
      <span>${item.name} x${item.qty}</span>
      <span>${window.ShopAida.formatCurrency(item.price * item.qty)} <button class="remove-btn" data-remove-cart-id="${escapeHtml(item.id)}" type="button">Remove</button></span>
    `;
    cartDiv.appendChild(div);
  });
  const total = cart.reduce((sum, item) => sum + item.price * item.qty, 0);
  document.getElementById('total').textContent = `Total: ${window.ShopAida.formatCurrency(total)}`;
}

// Update cart icon badge with pulse animation
function updateCartIcon(shouldPulse = false) {
  const icon = document.querySelector('.fa-shopping-cart');
  if (!icon) return;
  let cartArr = [];
  try {
    cartArr = JSON.parse(localStorage.getItem('cart')) || [];
  } catch(e) {
    console.warn(e);
  }
  const count = cartArr.reduce((sum, item) => sum + item.qty, 0);
  let badge = document.getElementById('cart-badge');
  if (!badge) {
    badge = document.createElement('span');
    badge.id = 'cart-badge';
    icon.parentElement.style.position = 'relative';
    icon.parentElement.appendChild(badge);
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

// On page load, load products and cart, update icon, and render products
window.addEventListener('DOMContentLoaded', () => {
  try {
    cart = JSON.parse(localStorage.getItem('cart')) || [];
  } catch(e) { cart = []; }
  document.querySelectorAll('.add-btn[onclick]').forEach(button => {
    const match = button.getAttribute('onclick')?.match(/addToCart\(\s*['"]?([^'")\s]+)['"]?\s*\)/);
    if (match) button.dataset.productId = match[1];
    button.removeAttribute('onclick');
  });
  document.addEventListener('click', event => {
    const addButton = event.target.closest('.add-btn[data-product-id]');
    if (addButton) {
      event.preventDefault();
      addToCart(addButton.dataset.productId, addButton);
      return;
    }
    const removeButton = event.target.closest('.remove-btn[data-remove-cart-id]');
    if (removeButton) {
      event.preventDefault();
      removeFromCart(removeButton.dataset.removeCartId);
    }
  });
  updateCartIcon();

  const searchInput = document.getElementById('search-input');
  const priceMin = document.getElementById('price-min');
  const priceMax = document.getElementById('price-max');
  const sortSelect = document.getElementById('sort-select');
  const resetBtn = document.getElementById('reset-filters');
  const filterToggle = document.getElementById('mobile-filter-toggle');
  const filterOptions = document.getElementById('filter-options');

  if (filterToggle && filterOptions) {
    filterToggle.addEventListener('click', () => {
      const expanded = filterToggle.getAttribute('aria-expanded') === 'true';
      filterToggle.setAttribute('aria-expanded', String(!expanded));
      filterOptions.classList.toggle('is-open', !expanded);
    });
  }
  window.addEventListener('resize', () => updateCategoryButtons(currentCategory, currentSubcategory));

  // wire the global search form in header (top-search)
  const globalForm = document.querySelector('.top-search');
  const globalSearch = document.getElementById('global-search');
  if (globalForm) {
    globalForm.onsubmit = function(e) {
      e.preventDefault();
      const q = (globalSearch?.value || '').trim();
      if (searchInput) { searchInput.value = q; searchInput.dispatchEvent(new Event('input')); }
    };
  }

  const debounce = (fn, wait = 250) => {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), wait);
    };
  };


  if (searchInput) searchInput.addEventListener('input', debounce(applyFilters, 300));
  [priceMin, priceMax, sortSelect].forEach(el => { if (el) el.addEventListener('change', applyFilters); });
  if (resetBtn) resetBtn.addEventListener('click', () => {
    if (searchInput) searchInput.value = '';
    if (priceMin) priceMin.value = '';
    if (priceMax) priceMax.value = '';
    if (sortSelect) sortSelect.value = 'default';
    // reset category filters as well
    setCategoryFilter(null, null);
    applyFilters();
  });

  if (document.getElementById('products-grid')) {
    loadProducts();
  }
  if (document.getElementById('cart')) {
    renderCart();
  }

  window.renderCategoryProducts = renderCategoryProducts;
  window.addToCart = addToCart;
  window.removeFromCart = removeFromCart;

});

// Checkout button handler (only on cart page)
// Remove incomplete checkout handler to fix syntax errors
