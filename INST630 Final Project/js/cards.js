import createViewer from './turntable_viewer.js';
import { displayValue, formatNumber, ownerName, yearsOwned, storyHTML, groupStats, loadData, fillCarMenus, setupMenus } from './helpers.js';

function compareHTML(car, stats) {
  const bars = [
    { label: 'This car', value: car.miles, highlight: true },
    { label: 'Average', value: stats.averageMiles },
    { label: 'Highest', value: stats.highestMiles }
  ];

  const barHTML = bars
    .map((bar) => {
      const height = bar.value ? Math.max(4, Math.round((bar.value / stats.highestMiles) * 100)) : 0;
      const shortValue = bar.value ? `${Math.round(bar.value / 1000)}k` : 'N/A';
      return `
        <div class="compare-bar ${bar.highlight ? 'highlight' : ''}">
          <span class="compare-value">${shortValue}</span>
          <span class="compare-fill" style="--bar-height: ${height}%"></span>
          <span class="compare-label">${bar.label}</span>
        </div>
      `;
    })
    .join('');

  let summary = 'No mileage was listed for this car.';
  if (car.miles) {
    const difference = car.miles - stats.averageMiles;
    const direction = difference >= 0 ? 'more' : 'fewer';
    summary = `${formatNumber(Math.abs(difference))} ${direction} miles than the group average of ${formatNumber(stats.averageMiles)}.`;
  }

  return `
    <div class="compare-chart" role="img" aria-label="Mileage compared to the group. ${summary}">
      ${barHTML}
    </div>
    <p class="compare-summary">${summary}</p>
  `;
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
  const total = Math.max(photos.length, 1) + 1;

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
    <section class="card-box viewer-box gallery" aria-label="Photos and 3D model">
      <div class="gallery-stage">
        ${pictureSlides}
        <div class="gallery-slide viewer" id="viewer-slot">
          <div class="viewer-zoom">
            <button id="btn-zoom-in" aria-label="Zoom in">+</button>
            <button id="btn-zoom-out" aria-label="Zoom out">−</button>
          </div>
          <div class="viewer-notes">
            <p class="viewer-hint">drag to spin</p>
            ${creditHTML(car)}
          </div>
        </div>
        <button class="viewer-arrow prev" id="btn-prev" aria-label="Previous">‹</button>
        <button class="viewer-arrow next" id="btn-next" aria-label="Next">›</button>
      </div>
      <div class="gallery-thumbs" data-total="${total}">
        ${pictureThumbs}
        <button class="gallery-thumb gallery-thumb-3d" data-slide="${total - 1}" aria-label="3D model">3D</button>
      </div>
    </section>
  `;
}

function showCarCard(car, stats) {
  const colorSwatch = `<span class="swatch ${car.colorListed ? '' : 'unlisted'}" style="--swatch: ${car.paint}"></span>`;

  return `
    <article class="car-card" aria-label="${displayValue(ownerName(car))}'s car">
      <div class="title-boxes">
        <h2 class="title-box car-name">${displayValue(car.title)}</h2>
        <span class="title-box car-year">${displayValue(car.year)}</span>
        <span class="car-owner">driven by <strong>${displayValue(ownerName(car))}</strong></span>
      </div>

      ${galleryHTML(car)}

      <section class="card-box stats-box">
        <h3 class="box-heading">Stats</h3>
        <dl class="stats-list">
          <div><dt>Driver</dt><dd>${displayValue(ownerName(car))}</dd></div>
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
        <h3 class="box-heading">Fun facts from the driver</h3>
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

  try {
    viewer = createViewer();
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
    return cars
      .map(
        (car, index) =>
          `<option value="${index}" ${index === current ? 'selected' : ''}>${displayValue(ownerName(car))} (${displayValue(car.model)})</option>`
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

    container.innerHTML = `
      <div class="card-toolbar">
        <label class="driver-select">
          <span>Driver</span>
          <select id="driver-select">${driverOptions()}</select>
        </label>
      </div>
      ${showCarCard(car, stats)}
      ${carouselHTML()}
    `;

    const slot = container.querySelector('#viewer-slot');
    if (viewer) {
      viewer.mount(slot);
      viewer.showCar(car);
    } else {
      slot.insertAdjacentHTML('afterbegin', '<p class="viewer-fallback">3D isn\'t available on this browser, but everything else still works.</p>');
    }

    container.querySelector('#btn-prev').onclick = () => setSlide(slide - 1);
    container.querySelector('#btn-next').onclick = () => setSlide(slide + 1);
    container.querySelectorAll('.gallery-thumb').forEach((thumb) => {
      thumb.addEventListener('click', () => setSlide(Number(thumb.dataset.slide)));
    });
    container.querySelector('#btn-zoom-in').onclick = () => viewer && viewer.zoomBy(0.85);
    container.querySelector('#btn-zoom-out').onclick = () => viewer && viewer.zoomBy(1.18);
    container.querySelector('#driver-select').onchange = (event) => show(Number(event.target.value));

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

document.addEventListener('DOMContentLoaded', async () => {
  console.log('Starting cards page...');
  setupMenus();

  try {
    cars = await loadData();
    console.log(`Loaded ${cars.length} cars`);
    fillCarMenus(cars);

    cardView = createCardView(document.querySelector('#card-view'), cars, groupStats(cars), {
      onShow: (car) => history.replaceState(null, '', `#${car.slug}`)
    });
    cardView.show(carFromHash());

    window.addEventListener('hashchange', () => cardView.show(carFromHash()));

    document.addEventListener('keydown', (event) => {
      if (event.target.tagName === 'SELECT') {
        return;
      }
      if (event.key === 'ArrowLeft') {
        cardView.previousSlide();
      } else if (event.key === 'ArrowRight') {
        cardView.nextSlide();
      }
    });

    console.log('Application ready!');
  } catch (error) {
    console.error('Application failed to start:', error);
    showError(error.message);
  }
});
