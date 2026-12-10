const fs = require('fs');
const path = require('path');

const inputPath = process.argv[2] || 'data/responses.json';
const outputPath = process.argv[3] || 'data/cars.json';

const COLUMNS = {
  timestamp: 'timestamp',
  name: 'name',
  car: 'drive',
  miles: 'miles',
  color: 'color',
  acquired: 'first get',
  story: 'stories',
  photo: 'picture'
};

const MAKES = {
  ford: 'Ford',
  toyota: 'Toyota',
  mazda: 'Mazda',
  honda: 'Honda',
  hyundai: 'Hyundai',
  infiniti: 'Infiniti',
  chevrolet: 'Chevrolet',
  chevy: 'Chevrolet',
  scion: 'Scion',
  nissan: 'Nissan',
  subaru: 'Subaru',
  kia: 'Kia',
  bmw: 'BMW',
  tesla: 'Tesla',
  jeep: 'Jeep',
  lexus: 'Lexus',
  volkswagen: 'Volkswagen',
  vw: 'Volkswagen'
};

const MODELS = {
  focus: { name: 'Focus', body: 'sedan', length: 4.53 },
  corolla: { name: 'Corolla', body: 'sedan', length: 4.6 },
  miata: { name: 'MX-5 Miata', body: 'roadster', length: 3.9 },
  crv: { name: 'CR-V', body: 'suv', length: 4.6 },
  camry: { name: 'Camry', body: 'sedan', length: 4.85 },
  elantra: { name: 'Elantra', body: 'sedan', length: 4.7 },
  q50: { name: 'Q50', body: 'sport', length: 4.8 },
  sonata: { name: 'Sonata', body: 'sedan', length: 4.8 },
  trax: { name: 'Trax', body: 'suv', length: 4.5 },
  highlander: { name: 'Highlander', body: 'suv', length: 4.75 },
  ia: { name: 'iA', body: 'sedan', length: 4.35 },
  silverado: { name: 'Silverado', body: 'truck', length: 5.8 },
  civic: { name: 'Civic', body: 'sedan', length: 4.6 }
};

const PAINT = [
  { words: ['white', 'ice cap', 'pearl'], hex: '#eef1f3', name: 'White' },
  { words: ['black'], hex: '#1c1f24', name: 'Black' },
  { words: ['silver', 'sliver'], hex: '#b9c0c7', name: 'Silver' },
  { words: ['gray', 'grey', 'grayish'], hex: '#7b8189', name: 'Gray' },
  { words: ['blue'], hex: '#2f6fb8', name: 'Blue' },
  { words: ['red'], hex: '#c0392b', name: 'Red' },
  { words: ['green'], hex: '#3b8c5a', name: 'Green' },
  { words: ['orange'], hex: '#e67e22', name: 'Orange' },
  { words: ['yellow'], hex: '#f1c40f', name: 'Yellow' }
];

const NO_PAINT = '#a9b4ab';

const OVERRIDES = {
  Avery: { details: { oddWheel: true } },
  'Michael (Saturday)': {
    paint: '#4a4d52',
    details: { blackRoof: true, redCalipers: true, lowered: 0.025, wheel: { color: 'black', style: 'multi', spokes: 10 } }
  },
  'Jeff / Chi': { paint: '#8a8e93' },
  Lucas: { paint: '#2c4f8f' },
  Yuhan: { paint: '#1f3456' },
  Raz: { paint: '#4b4f55', details: { plate: 'RIEN' } },
  Angela: { paint: '#4f6577' },
  ProtoCJ: { details: { tint: true } },
  Daikyi: { paint: '#b9bdc1' },
  Floober: { paint: '#eef0f0', details: { plate: 'LAUV3R' } },
  Wendell: { paint: '#3c3f44' }
};

const PHOTO_SOURCE = 'data/Post a picture of your car! (If you have one) (File responses)';

function findColumn(questions, word) {
  return questions.find((question) => question.toLowerCase().includes(word));
}

function titleCase(text) {
  return text
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function readCar(text) {
  const words = text
    .replace(/,/g, ' ')
    .replace(/([a-z])((19|20)\d{2})\b/gi, '$1 $2')
    .split(/\s+/)
    .filter((word) => word !== '');
  let make = '';
  let model = null;
  let modelKey = '';
  let year = null;
  const extra = [];

  words.forEach((word) => {
    const key = word.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (/^(19|20)\d{2}$/.test(key) && year === null) {
      year = Number(key);
    } else if (MAKES[key] && make === '') {
      make = MAKES[key];
    } else if (MODELS[key] && model === null) {
      model = MODELS[key];
      modelKey = key;
    } else if (!(/^\d{4}$/.test(key) && Number(key) >= 1900)) {
      extra.push(word);
    }
  });

  const trim = extra
    .map((word) => (word.length <= 3 ? word.toUpperCase() : titleCase(word)))
    .join(' ');

  return {
    make: make,
    model: model ? model.name : titleCase(extra.join(' ')),
    modelKey: modelKey,
    trim: model ? trim : '',
    year: year,
    body: model ? model.body : 'sedan',
    length: model ? model.length : 4.6
  };
}

function readMiles(text) {
  const match = text.replace(/,/g, '').match(/(\d+(\.\d+)?)\s*(k)?/i);
  if (!match) {
    return null;
  }
  const number = Number(match[1]);
  return Math.round(match[3] ? number * 1000 : number);
}

function readPaint(text) {
  const lower = text.toLowerCase();
  const paint = PAINT.find((option) => option.words.some((word) => lower.includes(word)));
  if (!paint) {
    return { color: text === '' ? 'Not listed' : titleCase(text), hex: NO_PAINT, listed: text !== '' };
  }
  const tidy = lower.trim() === 'sliver' ? 'Silver' : titleCase(text);
  return { color: tidy, hex: paint.hex, listed: true };
}

function readAcquired(text) {
  const years = text.match(/(19|20)\d{2}/g);
  return years ? Number(years[years.length - 1]) : null;
}

function tidyAcquired(text) {
  if (/^\d{4}\.0$/.test(text)) {
    return text.replace('.0', '');
  }
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function readPhoto(link) {
  const match = link.match(/id=([\w-]+)/);
  if (!match) {
    return { link: '', thumb: '' };
  }
  return {
    link: link,
    thumb: `https://drive.google.com/thumbnail?id=${match[1]}&sz=w800`
  };
}

function readName(text) {
  const brackets = text.match(/^(.*?)\s*\((.*)\)$/);
  if (brackets) {
    return { name: brackets[1].trim(), nickname: brackets[2].trim() };
  }
  const slash = text.split('/');
  if (slash.length > 1) {
    return { name: slash[0].trim(), nickname: slash.slice(1).join('/').trim() };
  }
  return { name: text.trim(), nickname: '' };
}

function slug(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function readPhotoName(fileName) {
  let base = fileName.replace(/\.[^.]+$/, '');
  if (base.includes(' - ')) {
    base = base.split(' - ').pop();
  }
  const number = base.match(/\s(\d+)$/);
  return {
    name: slug(base.replace(/\s\d+$/, '')),
    number: number ? Number(number[1]) : 1
  };
}

function findPerson(cars, name) {
  const exact = cars.find((option) => slug(option.ownerTyped) === name);
  if (exact) {
    return exact;
  }
  const parts = name.split('-');
  const byWords = cars.filter((option) => slug(option.ownerTyped).split('-').every((word) => parts.includes(word)));
  if (byWords.length === 1) {
    return byWords[0];
  }
  const byFirstName = cars.filter((option) => name.startsWith(slug(option.owner)));
  return byFirstName.length === 1 ? byFirstName[0] : null;
}

const MODEL_FOLDER = 'assets/models';

function readCredit(file) {
  if (!/\.glb$/i.test(file)) {
    return null;
  }
  const bytes = fs.readFileSync(file);
  const length = bytes.readUInt32LE(12);
  const asset = JSON.parse(bytes.subarray(20, 20 + length).toString('utf8')).asset || {};
  const extras = asset.extras;
  if (!extras || !extras.author) {
    return null;
  }
  return {
    title: extras.title || '',
    author: extras.author.replace(/\s*\(.*\)$/, ''),
    license: (extras.license || '').replace(/\s*\(.*\)$/, ''),
    source: extras.source || ''
  };
}

function matchModels(cars) {
  if (!fs.existsSync(MODEL_FOLDER)) {
    return;
  }
  const settingsFile = path.join(MODEL_FOLDER, 'models.json');
  const settings = fs.existsSync(settingsFile) ? JSON.parse(fs.readFileSync(settingsFile, 'utf8')) : {};
  const files = fs.readdirSync(MODEL_FOLDER).filter((file) => /\.(glb|gltf)$/i.test(file));

  files.forEach((file) => {
    const car = findPerson(cars, slug(file.replace(/\.[^.]+$/, '')));
    if (!car) {
      console.log(`Model not matched to anyone (rename it after the person): ${file}`);
      return;
    }
    const credit = readCredit(path.join(MODEL_FOLDER, file));
    car.model3d = { url: `${MODEL_FOLDER}/${file}`, ...(credit ? { credit: credit } : {}), ...(settings[file] || {}) };
  });
}

function matchPhotos(cars) {
  const plan = [];
  if (!fs.existsSync(PHOTO_SOURCE)) {
    return plan;
  }

  const files = fs.readdirSync(PHOTO_SOURCE).filter((file) => /\.(jpe?g|png)$/i.test(file));
  const unmatched = [];

  files.forEach((file) => {
    const photo = readPhotoName(file);
    const car = findPerson(cars, photo.name);
    if (!car) {
      unmatched.push(file);
      return;
    }
    car.photoFiles.push({ file: file, number: photo.number });
  });

  cars.forEach((car) => {
    car.photoFiles.sort((a, b) => a.number - b.number);
    car.photos = car.photoFiles.map((photo, index) => {
      const name = `${slug(car.ownerTyped)}-${index + 1}.jpg`;
      plan.push({
        source: `${PHOTO_SOURCE}/${photo.file}`,
        large: `assets/photos/${name}`,
        small: `assets/photos/small/${name}`
      });
      return { large: `assets/photos/${name}`, small: `assets/photos/small/${name}` };
    });
    delete car.photoFiles;
  });

  if (unmatched.length > 0) {
    console.log(`Photos not matched to anyone (rename them after the person to use them): ${unmatched.join(', ')}`);
  }
  return plan;
}

const raw = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
const columns = {};
Object.keys(COLUMNS).forEach((key) => {
  columns[key] = findColumn(raw.questions, COLUMNS[key]);
});

const cars = raw.responses.map((response, index) => {
  const typedName = response[columns.name];
  const person = readName(typedName);
  const car = readCar(response[columns.car]);
  const paint = readPaint(response[columns.color]);
  const photo = readPhoto(response[columns.photo]);
  const fixes = OVERRIDES[typedName] || {};

  const year = fixes.year || car.year;
  const acquiredText = response[columns.acquired];

  return {
    id: index + 1,
    slug: slug(typedName),
    owner: person.name,
    nickname: person.nickname,
    ownerTyped: typedName,
    make: car.make,
    model: car.model,
    trim: car.trim,
    year: year,
    carTyped: response[columns.car],
    title: [car.make, car.model, car.trim].filter((part) => part !== '').join(' '),
    miles: readMiles(response[columns.miles]),
    milesTyped: response[columns.miles],
    color: fixes.color || paint.color,
    colorListed: paint.listed || Boolean(fixes.color),
    paint: fixes.paint || paint.hex,
    acquired: readAcquired(acquiredText),
    acquiredText: tidyAcquired(acquiredText),
    story: response[columns.story],
    photo: photo.link,
    photoThumb: photo.thumb,
    body: car.body,
    modelKey: car.modelKey,
    length: car.length,
    details: fixes.details || {},
    photos: [],
    photoFiles: [],
    submitted: response[columns.timestamp]
  };
});

const plan = matchPhotos(cars);
matchModels(cars);
fs.writeFileSync('data/photo-plan.json', JSON.stringify(plan, null, 2));

fs.writeFileSync(outputPath, JSON.stringify(cars, null, 2));
console.log(`Wrote ${cars.length} cars to ${outputPath}`);
cars.forEach((car) => {
  console.log(`${String(car.id).padStart(2)}  ${car.owner.padEnd(10)} ${String(car.year).padEnd(5)} ${car.title.padEnd(28)} ${String(car.miles).padStart(7)} mi  ${car.color.padEnd(24)} [${car.modelKey}] photos: ${car.photos.length}${car.model3d ? `  model file: ${car.model3d.url}` : ""}`);
});
console.log(`Next: powershell -ExecutionPolicy Bypass -File tools/resize-photos.ps1  (makes the ${plan.length} web sized photos)`);
