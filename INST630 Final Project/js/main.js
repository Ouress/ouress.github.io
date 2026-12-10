function displayValue(value) {
  if (value === undefined || value === null || value === '') {
    return 'Not listed';
  }
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function formatNumber(number) {
  if (number === null || number === undefined) {
    return 'Not listed';
  }
  return number.toLocaleString('en-US');
}

function ownerName(car) {
  return car.nickname ? `${car.owner} (${car.nickname})` : car.owner;
}

function yearsOwned(car) {
  if (!car.acquired) {
    return 'Not listed';
  }
  const years = new Date().getFullYear() - car.acquired;
  if (years <= 0) {
    return 'Less than a year';
  }
  return years === 1 ? '1 year' : `${years} years`;
}

function storyHTML(story) {
  if (!story) {
    return '<p class="empty-note">No story shared... yet.</p>';
  }
  const blocks = story.split(/\n\s*\n/);
  return blocks
    .map((block) => {
      const lines = block.split('\n').map((line) => line.trim()).filter((line) => line !== '');
      if (lines.every((line) => line.startsWith('- '))) {
        return `<ul>${lines.map((line) => `<li>${displayValue(line.slice(2))}</li>`).join('')}</ul>`;
      }
      return `<p>${lines.map(displayValue).join('<br>')}</p>`;
    })
    .join('')
    .replaceAll('</ul><ul>', '');
}

function groupStats(cars) {
  const miles = cars.map((car) => car.miles).filter((value) => value !== null);
  const total = miles.reduce((sum, value) => sum + value, 0);
  return {
    averageMiles: Math.round(total / miles.length),
    highestMiles: Math.max(...miles)
  };
}

async function loadData() {
  try {
    const response = await fetch('./data/cars.json');
    if (!response.ok) {
      throw new Error(`HTTP error: ${response.status}`);
    }
    const data = await response.json();
    console.log('data loaded', data);

    return data;
  } catch (error) {
    console.error('Failed to load data:', error);
    throw new Error('Could not load the cars. Is the page running in Live Server?');
  }
}

function hasDetailedModel(car) {
  return Boolean(car.model3d);
}

function menuOrder(cars) {
  const indexes = cars.map((car, index) => index);
  return [
    ...indexes.filter((index) => hasDetailedModel(cars[index])),
    ...indexes.filter((index) => !hasDetailedModel(cars[index]))
  ];
}

function carMenuLabel(car) {
  const tag = hasDetailedModel(car) ? ' <span class="tag-3d">3D</span>' : '';
  return `${displayValue(ownerName(car))} (${displayValue(car.model)})${tag}`;
}

function fillCarMenus(cars) {
  document.querySelectorAll('[data-car-menu]').forEach((list) => {
    list.innerHTML = menuOrder(cars)
      .map(
        (index) => `
          <li>
            <a href="cards.html#${cars[index].slug}">${carMenuLabel(cars[index])}</a>
          </li>
        `
      )
      .join('');
  });
}

function setupMenus() {
  const menus = () => document.querySelectorAll('.nav-menu');

  document.addEventListener('click', (event) => {
    menus().forEach((menu) => {
      if (!menu.contains(event.target) || event.target.closest('a')) {
        menu.open = false;
      }
    });
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      menus().forEach((menu) => {
        menu.open = false;
      });
    }
  });
}

const SECONDS_PER_PHOTO = 7;

function shuffle(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function marqueeItem(car, copy) {
  const hidden = copy ? 'aria-hidden="true" tabindex="-1"' : '';
  return `
    <a class="marquee-item" href="cards.html#${car.slug}" ${hidden}>
      <img src="${car.photos[0].large}" alt="${copy ? '' : `${displayValue(ownerName(car))}'s ${displayValue(car.year)} ${displayValue(car.title)}`}" decoding="async">
      <span class="marquee-caption">
        <strong>${displayValue(ownerName(car))}</strong>
        <span>${displayValue(car.year)} ${displayValue(car.title)}</span>
      </span>
    </a>
  `;
}

function setupMarquee(cars) {
  const track = document.querySelector('#marquee-track');
  const featured = shuffle(cars.filter((car) => car.photos && car.photos.length > 0));
  if (featured.length === 0) {
    track.closest('.marquee').hidden = true;
    return;
  }
  const items = featured.map((car) => marqueeItem(car, false)).join('');
  const copies = featured.map((car) => marqueeItem(car, true)).join('');
  track.innerHTML = items + copies;
  track.style.setProperty('--duration', `${featured.length * SECONDS_PER_PHOTO}s`);

  track.querySelectorAll('img').forEach((image) => {
    const show = () => image.classList.add('loaded');
    if (image.complete) {
      show();
    } else {
      image.addEventListener('load', show);
      image.addEventListener('error', show);
    }
  });
}

function compareHTML(car, stats) {
  let summary = 'No mileage was listed for this car.';
  if (car.miles) {
    const difference = car.miles - stats.averageMiles;
    const direction = difference >= 0 ? 'more' : 'fewer';
    summary = `${formatNumber(Math.abs(difference))} ${direction} miles than the group average of ${formatNumber(stats.averageMiles)}.`;
  }

  return `
    <div class="compare-chart">
      <canvas id="compare-canvas" role="img" aria-label="Mileage compared to the group. ${summary}"></canvas>
    </div>
    <p class="compare-summary">${summary}</p>
  `;
}

function cssColor(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function drawCompareChart(canvas, car, stats) {
  if (!canvas) {
    return null;
  }
  if (typeof Chart === 'undefined') {
    canvas.closest('.compare-chart').hidden = true;
    return null;
  }

  const accent = cssColor('--accent');
  const bar = cssColor('--bar');
  const muted = cssColor('--muted');
  const border = cssColor('--border');
  Chart.defaults.font.family = cssColor('--font');

  return new Chart(canvas, {
    type: 'bar',
    data: {
      labels: ['This car', 'Average', 'Highest'],
      datasets: [
        {
          label: 'Miles',
          data: [car.miles, stats.averageMiles, stats.highestMiles],
          backgroundColor: [accent, bar, bar],
          borderRadius: 4,
          maxBarThickness: 52
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        title: { display: true, text: 'Miles driven', color: muted },
        tooltip: {
          callbacks: {
            label: (item) => `${formatNumber(item.raw)} mi`
          }
        }
      },
      scales: {
        x: {
          title: { display: true, text: 'Car', color: muted },
          ticks: { color: muted },
          grid: { display: false }
        },
        y: {
          beginAtZero: true,
          title: { display: true, text: 'Miles', color: muted },
          ticks: { color: muted, callback: (value) => `${Math.round(value / 1000)}k` },
          grid: { color: border }
        }
      }
    }
  });
}

function creditHTML(car) {
  const credit = car.model3d && car.model3d.credit;
  if (!credit) {
    return '';
  }
  const title = credit.source
    ? `<a href="${displayValue(credit.source)}" target="_blank" rel="noopener">${displayValue(credit.title)}</a>`
    : displayValue(credit.title);
  return `<p class="viewer-credit">3D model based on ${title} by ${displayValue(credit.author)}${credit.license ? ` (${displayValue(credit.license)})` : ''}</p>`;
}

function galleryHTML(car) {
  const photos = car.photos || [];
  const alt = `${displayValue(car.owner)}'s ${displayValue(car.title)}`;
  const has3d = Boolean(car.model3d);
  const total = Math.max(photos.length, 1) + (has3d ? 1 : 0);

  const pictureSlides = photos.length > 0
    ? photos
      .map(
        (photo, index) => `
          <a class="gallery-slide gallery-photo ${index === 0 ? 'active' : ''}" href="${photo.large}" target="_blank" rel="noopener" aria-label="Open photo ${index + 1} full size">
            <img src="${photo.large}" alt="${alt}, photo ${index + 1}" loading="${index === 0 ? 'eager' : 'lazy'}">
          </a>
        `
      )
      .join('')
    : `
      <div class="gallery-slide gallery-placeholder active" style="--swatch: ${car.paint}">
        <span class="placeholder-mark" aria-hidden="true"></span>
        <p class="placeholder-title">yo remember to add photos here bruh</p>
      </div>
    `;

  const pictureThumbs = photos.length > 0
    ? photos
      .map(
        (photo, index) => `
          <button class="gallery-thumb ${index === 0 ? 'active' : ''}" data-slide="${index}" aria-label="Photo ${index + 1}">
            <img src="${photo.small}" alt="" loading="lazy">
          </button>
        `
      )
      .join('')
    : `<button class="gallery-thumb gallery-thumb-empty active" data-slide="0" aria-label="No photos yet" style="--swatch: ${car.paint}"></button>`;

  return `
    <section class="card-box viewer-box gallery" aria-label="${has3d ? 'Photos and 3D model' : 'Photos'}">
      <div class="gallery-stage">
        ${pictureSlides}
        ${has3d ? `
        <div class="gallery-slide viewer" id="viewer-slot">
          <div class="viewer-zoom">
            <button id="btn-zoom-in" aria-label="Zoom in">+</button>
            <button id="btn-zoom-out" aria-label="Zoom out">−</button>
          </div>
          <div class="viewer-notes">
            <p class="viewer-hint">Drag model to spin</p>
            ${creditHTML(car)}
          </div>
        </div>` : ''}
        ${total > 1 ? `
        <button class="viewer-arrow prev" id="btn-prev" aria-label="Previous">‹</button>
        <button class="viewer-arrow next" id="btn-next" aria-label="Next">›</button>` : ''}
      </div>
      <div class="gallery-thumbs" data-total="${total}">
        ${pictureThumbs}
        ${has3d ? `<button class="gallery-thumb gallery-thumb-3d" data-slide="${total - 1}" aria-label="3D model">3D</button>` : ''}
      </div>
    </section>
  `;
}

function showCarCard(car, stats) {
  const colorSwatch = `<span class="swatch ${car.colorListed ? '' : 'unlisted'}" style="--swatch: ${car.paint}"></span>`;

  return `
    <article class="car-card" aria-label="${displayValue(ownerName(car))}'s car">
      <div class="title-boxes">
        <h2 class="title-box car-name">${displayValue(car.year)} ${displayValue(car.title)}</h2>
        <span class="car-owner">driven by <strong>${displayValue(ownerName(car))}</strong></span>
      </div>

      ${galleryHTML(car)}

      <section class="card-box stats-box">
        <h3 class="box-heading">Stats</h3>
        <dl class="stats-list">
          <div><dt>Owner</dt><dd>${displayValue(ownerName(car))}</dd></div>
          <div><dt>Model year</dt><dd>${displayValue(car.year)}</dd></div>
          <div><dt>Color</dt><dd>${colorSwatch}${displayValue(car.color)}</dd></div>
          <div><dt>Year acquired</dt><dd>${displayValue(car.acquiredText)}</dd></div>
          <div><dt>Ownership length</dt><dd>${yearsOwned(car)}</dd></div>
          <div><dt>Mileage</dt><dd>${formatNumber(car.miles)} mi</dd></div>
        </dl>
      </section>

      <section class="card-box compare-box">
        <h3 class="box-heading">How does it compare?</h3>
        ${compareHTML(car, stats)}
      </section>

      <section class="card-box story-box">
        <h3 class="box-heading">Fun facts from the owner</h3>
        <div class="story-text">${storyHTML(car.story)}</div>
      </section>
    </article>
  `;
}

const CAROUSEL_SIZE = 6;
const CAROUSEL_DELAY = 3500;

function pickRandom(cars, skipIndex, count) {
  const indexes = cars.map((car, index) => index).filter((index) => index !== skipIndex);
  for (let i = indexes.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [indexes[i], indexes[j]] = [indexes[j], indexes[i]];
  }
  return indexes.slice(0, count);
}

function carouselItem(car, index) {
  const photo = car.photos && car.photos.length > 0
    ? `<img src="${car.photos[0].small}" alt="" loading="lazy">`
    : '';
  return `
    <div class="carousel-slide">
      <button class="carousel-card" data-index="${index}">
        <span class="carousel-photo" style="--swatch: ${car.paint}">${photo}</span>
        <span class="carousel-owner">${displayValue(ownerName(car))}</span>
        <span class="carousel-car">${displayValue(car.year)} ${displayValue(car.title)}</span>
        <span class="carousel-meta">${displayValue(car.color)} &middot; ${formatNumber(car.miles)} mi</span>
      </button>
    </div>
  `;
}

function createCardView(container, cars, stats, options = {}) {
  let current = 0;
  let picks = [];
  let offset = 0;
  let paused = false;
  let viewer = null;
  let compareChart = null;

  try {
    viewer = createViewer ? createViewer() : null;
  } catch (error) {
    console.warn('3D viewer unavailable:', error);
  }

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function carouselHTML() {
    const items = picks.map((index) => carouselItem(cars[index], index)).join('');
    return `
      <section class="carousel" aria-label="More cars">
        <div class="carousel-head">
          <h2 class="section-heading">View more cars here</h2>
          <div class="carousel-buttons">
            <button class="icon-button" data-carousel="prev" aria-label="Previous">‹</button>
            <button class="icon-button" data-carousel="next" aria-label="Next">›</button>
          </div>
        </div>
        <div class="carousel-window">
          <div class="carousel-track">${items}${items}</div>
        </div>
      </section>
    `;
  }

  function moveTrack(animate) {
    const track = container.querySelector('.carousel-track');
    if (!track) {
      return;
    }
    track.style.transition = animate ? '' : 'none';
    track.style.setProperty('--offset', offset);
    if (!animate) {
      track.getBoundingClientRect();
      track.style.transition = '';
    }
  }

  function step(direction) {
    const track = container.querySelector('.carousel-track');
    if (!track || picks.length === 0) {
      return;
    }
    if (direction > 0 && offset >= picks.length) {
      offset -= picks.length;
      moveTrack(false);
    }
    if (direction < 0 && offset === 0) {
      offset = picks.length;
      moveTrack(false);
    }
    offset += direction;
    moveTrack(true);
  }

  function setupCarousel() {
    const track = container.querySelector('.carousel-track');

    track.addEventListener('transitionend', (event) => {
      if (event.target !== track) {
        return;
      }
      if (offset >= picks.length) {
        offset -= picks.length;
        moveTrack(false);
      }
    });

    container.querySelectorAll('.carousel-card').forEach((card) => {
      card.addEventListener('click', () => show(Number(card.dataset.index)));
    });

    container.querySelector('[data-carousel="prev"]').onclick = () => step(-1);
    container.querySelector('[data-carousel="next"]').onclick = () => step(1);

    const carousel = container.querySelector('.carousel');
    carousel.addEventListener('pointerenter', () => { paused = true; });
    carousel.addEventListener('pointerleave', () => { paused = false; });
    carousel.addEventListener('focusin', () => { paused = true; });
    carousel.addEventListener('focusout', () => { paused = false; });
  }

  setInterval(() => {
    if (!paused && !reduceMotion && container.offsetParent !== null && !document.hidden) {
      step(1);
    }
  }, CAROUSEL_DELAY);

  function driverOptions() {
    return menuOrder(cars)
      .map(
        (index) =>
          `<li><button type="button" data-car="${index}" ${index === current ? 'aria-current="true"' : ''}>${carMenuLabel(cars[index])}</button></li>`
      )
      .join('');
  }

  let slide = 0;

  function setSlide(index) {
    const slides = container.querySelectorAll('.gallery-slide');
    if (slides.length === 0) {
      return;
    }
    slide = (index + slides.length) % slides.length;
    slides.forEach((element, k) => element.classList.toggle('active', k === slide));
    container.querySelectorAll('.gallery-thumb').forEach((thumb) => {
      thumb.classList.toggle('active', Number(thumb.dataset.slide) === slide);
    });
    container.querySelector('.gallery').classList.toggle('on-3d', slides[slide].id === 'viewer-slot');
  }

  function show(index) {
    current = (index + cars.length) % cars.length;
    const car = cars[current];
    picks = pickRandom(cars, current, CAROUSEL_SIZE);
    offset = 0;
    slide = 0;

    if (compareChart) {
      compareChart.destroy();
      compareChart = null;
    }

    container.innerHTML = `
      <div class="card-toolbar">
        <div class="driver-select">
          <span>Owner</span>
          <details class="nav-menu driver-menu">
            <summary>${carMenuLabel(car)}</summary>
            <ul class="nav-menu-list">${driverOptions()}</ul>
          </details>
        </div>
      </div>
      ${showCarCard(car, stats)}
      ${carouselHTML()}
    `;

    const slot = container.querySelector('#viewer-slot');
    if (slot && viewer) {
      viewer.mount(slot);
      viewer.showCar(car);
    } else if (slot) {
      slot.insertAdjacentHTML('afterbegin', '<p class="viewer-fallback">3D isn\'t available on this browser, but everything else still works.</p>');
    }

    const prev = container.querySelector('#btn-prev');
    const next = container.querySelector('#btn-next');
    if (prev && next) {
      prev.onclick = () => setSlide(slide - 1);
      next.onclick = () => setSlide(slide + 1);
    }
    container.querySelectorAll('.gallery-thumb').forEach((thumb) => {
      thumb.addEventListener('click', () => setSlide(Number(thumb.dataset.slide)));
    });
    if (slot) {
      container.querySelector('#btn-zoom-in').onclick = () => viewer && viewer.zoomBy(0.85);
      container.querySelector('#btn-zoom-out').onclick = () => viewer && viewer.zoomBy(1.18);
    }
    container.querySelectorAll('.driver-menu [data-car]').forEach((button) => {
      button.onclick = () => show(Number(button.dataset.car));
    });

    compareChart = drawCompareChart(container.querySelector('#compare-canvas'), car, stats);

    setupCarousel();

    if (options.onShow) {
      options.onShow(car);
    }
  }

  return {
    show: show,
    nextSlide() {
      setSlide(slide + 1);
    },
    previousSlide() {
      setSlide(slide - 1);
    }
  };
}

let cars = [];
let cardView = null;

function showError(message) {
  document.querySelector('#card-view').innerHTML = `
    <div class="error">
      <h3>Error Loading Data</h3>
      <p>${message}</p>
      <button class="button" onclick="location.reload()">Try Again</button>
    </div>
  `;
}

function carFromHash() {
  const slug = decodeURIComponent(location.hash.slice(1));
  const index = cars.findIndex((car) => car.slug === slug);
  return index === -1 ? 0 : index;
}

let createViewer = null;

async function startCardsPage(container) {
  try {
    ({ default: createViewer } = await import('./turntable_viewer.js'));
  } catch (error) {
    console.warn('3D viewer unavailable:', error);
  }

  cardView = createCardView(container, cars, groupStats(cars), {
    onShow: (car) => history.replaceState(null, '', `#${car.slug}`)
  });
  cardView.show(carFromHash());

  window.addEventListener('hashchange', () => cardView.show(carFromHash()));

  document.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft') {
      cardView.previousSlide();
    } else if (event.key === 'ArrowRight') {
      cardView.nextSlide();
    }
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  setupMenus();
  const marquee = document.querySelector('#marquee-track');
  const cardContainer = document.querySelector('#card-view');

  try {
    cars = await loadData();
    fillCarMenus(cars);
    if (marquee) {
      setupMarquee(cars);
    }
    if (cardContainer) {
      await startCardsPage(cardContainer);
    }
  } catch (error) {
    console.error('Page failed to start:', error);
    if (cardContainer) {
      showError(error.message);
    } else if (marquee) {
      marquee.innerHTML = `<p class="error">${displayValue(error.message)}</p>`;
    }
  }
});
