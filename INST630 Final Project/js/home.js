import { displayValue, ownerName, loadData, fillCarMenus, setupMenus } from './helpers.js';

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

document.addEventListener('DOMContentLoaded', async () => {
  setupMenus();

  try {
    const cars = await loadData();
    fillCarMenus(cars);
    setupMarquee(cars);
  } catch (error) {
    console.error('Home page failed to start:', error);
    document.querySelector('#marquee-track').innerHTML = `<p class="error">${displayValue(error.message)}</p>`;
  }
});
