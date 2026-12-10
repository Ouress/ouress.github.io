const BASE = {
  style: 'sedan',
  clearance: 0.14,
  frontTaper: 0.78,
  rearTaper: 0.86,
  beltRise: 0.05,
  tumble: 0.78,
  bumperLift: [0.12, 0.1],
  wheel: { r: 0.32, w: 0.21, rim: 0.64, spokes: 5, style: 'spoke', color: 'silver' },
  head: { w: 0.46, h: 0.15, y: 0.76, z: 0.64 },
  tail: { w: 0.36, h: 0.13, y: 0.9, z: 0.7 },
  grille: { w: 0.6, h: 0.12, y: 0.72, style: 'mesh', chrome: false },
  intake: { w: 0.9, h: 0.16, y: 0.42 },
  plate: { front: 0.45, rear: 0.62 },
  handles: 'paint',
  exhaust: 'single',
  blackPillars: false,
  extras: {}
};

function spec(changes) {
  return {
    ...BASE,
    ...changes,
    wheel: { ...BASE.wheel, ...(changes.wheel || {}) },
    head: { ...BASE.head, ...(changes.head || {}) },
    tail: { ...BASE.tail, ...(changes.tail || {}) },
    grille: { ...BASE.grille, ...(changes.grille || {}) },
    intake: changes.intake === null ? null : { ...BASE.intake, ...(changes.intake || {}) },
    plate: { ...BASE.plate, ...(changes.plate || {}) },
    extras: { ...(changes.extras || {}) }
  };
}

const SPECS = {
  focus_mk3: spec({
    length: 4.534, width: 1.823, height: 1.465, wheelbase: 2.649, frontOverhang: 0.92,
    nose: 0.68, hood: 0.93, belt: 0.97, deck: 1.03, tailTop: 1.0,
    cowl: 1.45, roofFront: 2.2, roofRear: 3.2, glassRear: 3.85, bPillar: 2.72, cPillar: 3.35,
    wheel: { r: 0.315, spokes: 5, style: 'split' },
    head: { w: 0.44, h: 0.15, y: 0.77, z: 0.64 },
    tail: { w: 0.4, h: 0.13, y: 0.9, z: 0.68 },
    grille: { w: 0.5, h: 0.1, y: 0.68, style: 'mesh' },
    intake: { w: 0.95, h: 0.2, y: 0.4 },
    plate: { front: 0.4, rear: 0.55 }
  }),

  corolla_e170: spec({
    length: 4.64, width: 1.775, height: 1.475, wheelbase: 2.7, frontOverhang: 0.9,
    nose: 0.66, hood: 0.91, belt: 0.96, deck: 1.04, tailTop: 1.0,
    cowl: 1.5, roofFront: 2.28, roofRear: 3.35, glassRear: 3.95, bPillar: 2.8, cPillar: 3.45,
    wheel: { r: 0.31, style: 'spoke', spokes: 5 },
    head: { w: 0.5, h: 0.12, y: 0.77, z: 0.62 },
    grille: { w: 0.5, h: 0.06, y: 0.77, style: 'bars', chrome: true },
    intake: { w: 1.1, h: 0.28, y: 0.42 },
    plate: { front: 0.42, rear: 0.78 }
  }),

  corolla_e140: spec({
    length: 4.54, width: 1.76, height: 1.465, wheelbase: 2.6, frontOverhang: 0.9,
    nose: 0.68, hood: 0.93, belt: 0.98, deck: 1.05, tailTop: 1.02,
    cowl: 1.5, roofFront: 2.28, roofRear: 3.3, glassRear: 3.85, bPillar: 2.75, cPillar: 3.4,
    tumble: 0.8,
    wheel: { r: 0.3, style: 'cover', color: 'silver' },
    head: { w: 0.44, h: 0.16, y: 0.77, z: 0.64 },
    grille: { w: 0.55, h: 0.1, y: 0.74, style: 'bars', chrome: true },
    intake: { w: 0.8, h: 0.14, y: 0.42 },
    plate: { front: 0.45, rear: 0.82 }
  }),

  miata_nd_rf: spec({
    style: 'roadster',
    length: 3.915, width: 1.735, height: 1.235, wheelbase: 2.31, frontOverhang: 0.73,
    clearance: 0.12, frontTaper: 0.72, rearTaper: 0.84, beltRise: 0.03, tumble: 0.7,
    nose: 0.56, hood: 0.78, belt: 0.84, deck: 0.86, tailTop: 0.82,
    cowl: 1.55, roofFront: 2.05, roofRear: 2.45, glassRear: 3.25, bPillar: null, cPillar: 2.5,
    bumperLift: [0.08, 0.1],
    wheel: { r: 0.3, w: 0.205, rim: 0.72, spokes: 10, style: 'multi', color: 'silver' },
    head: { w: 0.36, h: 0.09, y: 0.64, z: 0.66 },
    tail: { w: 0.28, h: 0.1, y: 0.74, z: 0.72 },
    grille: { w: 0.62, h: 0.2, y: 0.4, style: 'mesh' },
    intake: null,
    plate: { front: 0.4, rear: 0.5 },
    exhaust: 'dual'
  }),

  crv_5: spec({
    style: 'suv',
    length: 4.586, width: 1.855, height: 1.689, wheelbase: 2.66, frontOverhang: 0.93,
    clearance: 0.2, beltRise: 0.08, tumble: 0.8, bumperLift: [0.16, 0.14],
    nose: 0.85, hood: 1.04, belt: 1.08, tailTop: 1.1,
    cowl: 1.4, roofFront: 2.15, roofRear: 4.05, glassRear: 4.45, bPillar: 2.75, cPillar: 3.95,
    wheel: { r: 0.355, w: 0.235, spokes: 5, style: 'split', color: 'gunmetal' },
    head: { w: 0.5, h: 0.13, y: 0.93, z: 0.62 },
    tail: { w: 0.14, h: 0.42, y: 1.08, z: 0.84 },
    grille: { w: 0.75, h: 0.18, y: 0.85, style: 'bars', chrome: true },
    intake: { w: 1.0, h: 0.2, y: 0.48 },
    plate: { front: 0.55, rear: 0.85 },
    blackPillars: true,
    extras: { cladding: true }
  }),

  crv_4: spec({
    style: 'suv',
    length: 4.55, width: 1.82, height: 1.65, wheelbase: 2.62, frontOverhang: 0.92,
    clearance: 0.19, beltRise: 0.1, tumble: 0.78, bumperLift: [0.16, 0.14],
    nose: 0.86, hood: 1.05, belt: 1.08, tailTop: 1.1,
    cowl: 1.35, roofFront: 2.1, roofRear: 4.0, glassRear: 4.42, bPillar: 2.7, cPillar: 3.9,
    wheel: { r: 0.35, w: 0.225, spokes: 5, style: 'split', color: 'silver' },
    head: { w: 0.5, h: 0.16, y: 0.94, z: 0.62 },
    tail: { w: 0.12, h: 0.48, y: 1.12, z: 0.85 },
    grille: { w: 0.72, h: 0.16, y: 0.86, style: 'bars', chrome: true },
    intake: { w: 0.9, h: 0.16, y: 0.46 },
    plate: { front: 0.55, rear: 0.88 },
    extras: { cladding: true }
  }),

  camry_xv50: spec({
    length: 4.805, width: 1.82, height: 1.47, wheelbase: 2.775, frontOverhang: 0.98,
    nose: 0.7, hood: 0.93, belt: 0.98, deck: 1.05, tailTop: 1.02,
    cowl: 1.6, roofFront: 2.38, roofRear: 3.5, glassRear: 4.1, bPillar: 2.92, cPillar: 3.6,
    wheel: { r: 0.32, spokes: 5, style: 'spoke' },
    head: { w: 0.52, h: 0.16, y: 0.78, z: 0.62 },
    grille: { w: 0.7, h: 0.1, y: 0.76, style: 'bars', chrome: true },
    intake: { w: 0.9, h: 0.2, y: 0.42 },
    plate: { front: 0.45, rear: 0.82 },
    handles: 'chrome'
  }),

  camry_xv30: spec({
    length: 4.805, width: 1.795, height: 1.49, wheelbase: 2.72, frontOverhang: 0.98,
    tumble: 0.8,
    nose: 0.7, hood: 0.94, belt: 1.0, deck: 1.06, tailTop: 1.03,
    cowl: 1.65, roofFront: 2.45, roofRear: 3.55, glassRear: 4.05, bPillar: 2.98, cPillar: 3.62,
    wheel: { r: 0.32, w: 0.215, rim: 0.6, spokes: 8, style: 'spoke' },
    head: { w: 0.52, h: 0.19, y: 0.77, z: 0.62 },
    grille: { w: 0.62, h: 0.14, y: 0.72, style: 'bars', chrome: true },
    intake: { w: 0.7, h: 0.12, y: 0.4 },
    plate: { front: 0.45, rear: 0.84 },
    handles: 'chrome',
    extras: { fog: true, sunroof: true }
  }),

  camry_xv80: spec({
    length: 4.92, width: 1.84, height: 1.445, wheelbase: 2.825, frontOverhang: 0.97,
    beltRise: 0.07, tumble: 0.76,
    nose: 0.66, hood: 0.9, belt: 0.96, deck: 1.02, tailTop: 1.0,
    cowl: 1.62, roofFront: 2.45, roofRear: 3.45, glassRear: 4.2, bPillar: 2.95, cPillar: 3.6,
    wheel: { r: 0.33, w: 0.235, rim: 0.68, spokes: 5, style: 'split', color: 'black' },
    head: { w: 0.42, h: 0.06, y: 0.79, z: 0.66 },
    tail: { w: 0.34, h: 0.07, y: 0.92, z: 0.7, bar: true },
    grille: { w: 1.25, h: 0.3, y: 0.46, style: 'mesh' },
    intake: null,
    plate: { front: 0.46, rear: 0.62 },
    blackPillars: true
  }),

  elantra_cn7: spec({
    length: 4.675, width: 1.825, height: 1.415, wheelbase: 2.72, frontOverhang: 0.92,
    beltRise: 0.07, tumble: 0.74,
    nose: 0.66, hood: 0.89, belt: 0.95, deck: 1.02, tailTop: 1.0,
    cowl: 1.55, roofFront: 2.3, roofRear: 3.05, glassRear: 4.0, bPillar: 2.78, cPillar: 3.55,
    wheel: { r: 0.315, spokes: 5, style: 'split', color: 'gunmetal' },
    head: { w: 0.5, h: 0.08, y: 0.78, z: 0.64 },
    tail: { w: 0.34, h: 0.08, y: 0.93, z: 0.7, bar: true },
    grille: { w: 1.3, h: 0.32, y: 0.5, style: 'mesh' },
    intake: null,
    plate: { front: 0.48, rear: 0.62 },
    blackPillars: true
  }),

  q50: spec({
    length: 4.783, width: 1.823, height: 1.443, wheelbase: 2.85, frontOverhang: 0.9,
    tumble: 0.74, beltRise: 0.06,
    nose: 0.68, hood: 0.9, belt: 0.95, deck: 1.0, tailTop: 0.97,
    cowl: 1.55, roofFront: 2.38, roofRear: 3.35, glassRear: 4.02, bPillar: 2.88, cPillar: 3.5,
    wheel: { r: 0.33, w: 0.225, rim: 0.66, spokes: 5, style: 'split' },
    head: { w: 0.48, h: 0.13, y: 0.75, z: 0.64 },
    grille: { w: 0.62, h: 0.26, y: 0.6, style: 'mesh', chrome: true },
    intake: { w: 1.1, h: 0.12, y: 0.36 },
    plate: { front: 0.42, rear: 0.62 },
    exhaust: 'dual',
    handles: 'chrome'
  }),

  sonata_nf: spec({
    length: 4.8, width: 1.83, height: 1.475, wheelbase: 2.73, frontOverhang: 0.98,
    nose: 0.7, hood: 0.94, belt: 0.99, deck: 1.06, tailTop: 1.03,
    cowl: 1.6, roofFront: 2.4, roofRear: 3.45, glassRear: 4.05, bPillar: 2.92, cPillar: 3.55,
    wheel: { r: 0.32, w: 0.215, spokes: 10, style: 'multi' },
    head: { w: 0.5, h: 0.18, y: 0.78, z: 0.63 },
    tail: { w: 0.4, h: 0.15, y: 0.9, z: 0.66 },
    grille: { w: 0.6, h: 0.14, y: 0.72, style: 'bars', chrome: true },
    intake: { w: 0.8, h: 0.14, y: 0.4 },
    plate: { front: 0.44, rear: 0.85 },
    handles: 'chrome',
    exhaust: 'dual'
  }),

  trax_2: spec({
    style: 'suv',
    length: 4.54, width: 1.823, height: 1.56, wheelbase: 2.7, frontOverhang: 0.9,
    clearance: 0.18, beltRise: 0.06, tumble: 0.76, bumperLift: [0.14, 0.12],
    nose: 0.78, hood: 0.96, belt: 1.0, tailTop: 1.03,
    cowl: 1.45, roofFront: 2.25, roofRear: 3.95, glassRear: 4.38, bPillar: 2.75, cPillar: 3.85,
    wheel: { r: 0.345, w: 0.225, rim: 0.72, spokes: 5, style: 'split', color: 'black' },
    head: { w: 0.55, h: 0.05, y: 0.9, z: 0.6 },
    tail: { w: 0.32, h: 0.08, y: 1.0, z: 0.7 },
    grille: { w: 1.1, h: 0.3, y: 0.56, style: 'mesh' },
    intake: null,
    plate: { front: 0.5, rear: 0.62 },
    blackPillars: true,
    extras: { cladding: true }
  }),

  highlander_xu20: spec({
    style: 'suv',
    length: 4.69, width: 1.825, height: 1.735, wheelbase: 2.715, frontOverhang: 0.95,
    clearance: 0.2, beltRise: 0.04, tumble: 0.82, bumperLift: [0.16, 0.14],
    nose: 0.88, hood: 1.06, belt: 1.1, tailTop: 1.12,
    cowl: 1.35, roofFront: 2.1, roofRear: 4.2, glassRear: 4.58, bPillar: 2.72, cPillar: 4.0,
    wheel: { r: 0.35, w: 0.225, spokes: 5, style: 'spoke' },
    head: { w: 0.5, h: 0.17, y: 0.93, z: 0.63 },
    tail: { w: 0.2, h: 0.3, y: 1.05, z: 0.82 },
    grille: { w: 0.62, h: 0.18, y: 0.87, style: 'bars', chrome: true },
    intake: { w: 0.8, h: 0.14, y: 0.48 },
    plate: { front: 0.55, rear: 0.9 },
    extras: { cladding: true, roofRails: true }
  }),

  scion_ia: spec({
    length: 4.32, width: 1.695, height: 1.47, wheelbase: 2.57, frontOverhang: 0.83,
    tumble: 0.76,
    nose: 0.68, hood: 0.9, belt: 0.96, deck: 1.03, tailTop: 1.0,
    cowl: 1.45, roofFront: 2.15, roofRear: 3.1, glassRear: 3.7, bPillar: 2.6, cPillar: 3.2,
    wheel: { r: 0.3, w: 0.185, spokes: 10, style: 'multi' },
    head: { w: 0.42, h: 0.12, y: 0.76, z: 0.64 },
    grille: { w: 0.95, h: 0.32, y: 0.55, style: 'mesh' },
    intake: null,
    plate: { front: 0.5, rear: 0.82 }
  }),

  silverado_t1: spec({
    style: 'truck',
    length: 5.885, width: 2.063, height: 1.99, wheelbase: 3.745, frontOverhang: 0.95,
    clearance: 0.3, frontTaper: 0.88, rearTaper: 0.97, beltRise: 0.0, tumble: 0.88, bumperLift: [0.12, 0.08],
    nose: 1.2, hood: 1.33, belt: 1.38, tailTop: 1.38,
    cowl: 1.75, roofFront: 2.35, roofRear: 3.72, glassRear: 3.85, bPillar: 2.85, cPillar: 3.8,
    bedFloor: 1.0, bedTop: 1.38,
    wheel: { r: 0.42, w: 0.28, rim: 0.52, spokes: 6, style: 'spoke', color: 'black' },
    head: { w: 0.34, h: 0.13, y: 1.2, z: 0.7 },
    tail: { w: 0.14, h: 0.4, y: 1.12, z: 0.9 },
    grille: { w: 1.55, h: 0.45, y: 1.02, style: 'mesh' },
    intake: { w: 1.4, h: 0.16, y: 0.62 },
    plate: { front: 0.6, rear: 0.68 },
    blackPillars: true,
    extras: { cladding: true, blackBumpers: true, towHooks: true }
  }),

  civic_10: spec({
    length: 4.63, width: 1.8, height: 1.415, wheelbase: 2.7, frontOverhang: 0.9,
    beltRise: 0.08, tumble: 0.74,
    nose: 0.64, hood: 0.88, belt: 0.93, deck: 1.0, tailTop: 0.98,
    cowl: 1.5, roofFront: 2.25, roofRear: 3.0, glassRear: 3.95, bPillar: 2.72, cPillar: 3.45,
    wheel: { r: 0.31, spokes: 5, style: 'split', color: 'gunmetal' },
    head: { w: 0.5, h: 0.11, y: 0.75, z: 0.62 },
    tail: { w: 0.48, h: 0.1, y: 0.9, z: 0.62 },
    grille: { w: 0.7, h: 0.1, y: 0.75, style: 'bars', chrome: true },
    intake: { w: 1.0, h: 0.22, y: 0.44 },
    plate: { front: 0.44, rear: 0.62 },
    blackPillars: true
  })
};

const FALLBACK = {
  sedan: 'camry_xv50',
  hatch: 'focus_mk3',
  sport: 'q50',
  suv: 'crv_5',
  roadster: 'miata_nd_rf',
  truck: 'silverado_t1'
};

export function pickSpec(car) {
  const year = car.year || 2015;
  const byModel = {
    focus: () => 'focus_mk3',
    corolla: () => (year >= 2014 ? 'corolla_e170' : 'corolla_e140'),
    miata: () => 'miata_nd_rf',
    crv: () => (year >= 2017 ? 'crv_5' : 'crv_4'),
    camry: () => (year >= 2025 ? 'camry_xv80' : year >= 2012 ? 'camry_xv50' : 'camry_xv30'),
    elantra: () => 'elantra_cn7',
    q50: () => 'q50',
    sonata: () => 'sonata_nf',
    trax: () => 'trax_2',
    highlander: () => 'highlander_xu20',
    ia: () => 'scion_ia',
    silverado: () => 'silverado_t1',
    civic: () => 'civic_10'
  };
  const key = byModel[car.modelKey] ? byModel[car.modelKey]() : FALLBACK[car.body] || 'camry_xv50';
  return SPECS[key];
}
