export function displayValue(value) {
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

export function formatNumber(number) {
  if (number === null || number === undefined) {
    return 'Not listed';
  }
  return number.toLocaleString('en-US');
}

export function ownerName(car) {
  return car.nickname ? `${car.owner} (${car.nickname})` : car.owner;
}

export function yearsOwned(car) {
  if (!car.acquired) {
    return 'Not listed';
  }
  const years = new Date().getFullYear() - car.acquired;
  if (years <= 0) {
    return 'Less than a year';
  }
  return years === 1 ? '1 year' : `${years} years`;
}

export function storyHTML(story) {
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

export function groupStats(cars) {
  const miles = cars.map((car) => car.miles).filter((value) => value !== null);
  const total = miles.reduce((sum, value) => sum + value, 0);
  return {
    averageMiles: Math.round(total / miles.length),
    highestMiles: Math.max(...miles)
  };
}

export async function loadData() {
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

export function fillCarMenus(cars) {
  document.querySelectorAll('[data-car-menu]').forEach((list) => {
    list.innerHTML = cars
      .map(
        (car) => `
          <li>
            <a href="cards.html#${car.slug}">
              <strong>${displayValue(ownerName(car))}</strong>
              <span>${displayValue(car.year)} ${displayValue(car.title)}</span>
            </a>
          </li>
        `
      )
      .join('');
  });
}

export function setupMenus() {
  const menus = document.querySelectorAll('.nav-menu');

  document.addEventListener('click', (event) => {
    menus.forEach((menu) => {
      if (!menu.contains(event.target) || event.target.closest('a')) {
        menu.open = false;
      }
    });
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      menus.forEach((menu) => {
        menu.open = false;
      });
    }
  });
}
