'use strict';

/* ===== Переход замка между первым экраном и приглашением ===== */
(() => {
  const page = document.querySelector('.page');
  const hero = document.querySelector('.hero');
  const invite = document.querySelector('.invite');
  const scene = document.querySelector('[data-castle-scene]');
  const castle = document.querySelector('[data-castle]');
  const archLayer = document.querySelector('.invite__art');
  if (!page || !hero || !invite || !scene || !castle) return;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let geometry;
  let frame = 0;

  function measure() {
    const pageRect = page.getBoundingClientRect();
    const heroRect = hero.getBoundingClientRect();
    const inviteRect = invite.getBoundingClientRect();
    // Общий слой замка обрезается по нижнему краю invite.
    scene.style.height = String(inviteRect.bottom - pageRect.top) + 'px';
    if (archLayer) {
      archLayer.style.top = `${inviteRect.top - pageRect.top}px`;
      archLayer.style.height = `${inviteRect.height}px`;
    }
    const unit = parseFloat(getComputedStyle(castle).width) / 63;
    geometry = {
      startScroll: heroRect.top + window.scrollY,
      endScroll: inviteRect.top + window.scrollY,
      startX: heroRect.left - pageRect.left + heroRect.width - 53 * unit,
      startY: heroRect.bottom - pageRect.top - 43 * unit,
      endX: inviteRect.left - pageRect.left + (inviteRect.width - 114.1 * unit) / 2,
      // Высота замка 760px, нижние 120px выходят за край invite.
      endY: inviteRect.bottom - pageRect.top - (76 - 12) * unit,
    };
    render();
    scene.classList.add('is-ready');
  }

  function render() {
    frame = 0;
    if (!geometry) return;
    const distance = Math.max(1, geometry.endScroll - geometry.startScroll);
    const progress = Math.max(0, Math.min(1, (window.scrollY - geometry.startScroll) / distance));
    // Переход обратим: при прокрутке вверх замок возвращается на первый экран.
    const eased = progress * progress * (3 - 2 * progress);
    const p = reducedMotion.matches ? (progress >= 1 ? 1 : 0) : eased;
    const mix = (start, end) => start + (end - start) * p;
    hero.style.setProperty('--hero-decor-opacity', String(1 - p));
    castle.style.setProperty('--castle-x', `${mix(geometry.startX, geometry.endX)}px`);
    castle.style.setProperty('--castle-y', `${mix(geometry.startY, geometry.endY)}px`);
    castle.style.setProperty('--castle-scale-x', String(mix(1, 1141 / 630)));
    castle.style.setProperty('--castle-scale-y', String(mix(1, 760 / 420)));
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(render);
  }

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', measure);
  window.addEventListener('pageshow', measure);
  reducedMotion.addEventListener('change', schedule);
  if ('ResizeObserver' in window) new ResizeObserver(measure).observe(page);
  if (document.fonts) document.fonts.ready.then(measure);
  window.addEventListener('load', measure, { once: true });
  measure();
})();

/* ===== Программа дня: активный пункт и точка на SVG-пути ===== */
(() => {
  const section = document.querySelector('[data-timeline]');
  if (!section) return;
  const list = section.querySelector('.timeline__list');
  const items = [...section.querySelectorAll('[data-timeline-item]')];
  const svg = section.querySelector('[data-timeline-svg]');
  const cursor = section.querySelector('[data-timeline-cursor]');
  let path = section.querySelector('[data-timeline-path]');
  if (!list || !items.length || !svg || !cursor || !path) return;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0;
  let centers = [];
  let fractions = items.map((_, i) => i / Math.max(1, items.length - 1));
  let length = 0;
  let markerScaleX = 1;
  let markerScaleY = 1;
  let stops = [];
  let activeIndex = -1;
  let currentFraction = 0;
  let motionFrame = 0;
  let motion = null;
  const moveDuration = 600;

  function measure() {
    centers = items.map(item => {
      const rect = item.getBoundingClientRect();
      return rect.top + window.scrollY + rect.height / 2;
    });
    const bodyRect = list.getBoundingClientRect();
    svg.style.top = `${centers[0] - window.scrollY - bodyRect.top}px`;
    svg.style.height = `${Math.max(1, centers.at(-1) - centers[0])}px`;
    length = path.getTotalLength();
    // Компенсируем растяжение SVG, чтобы круг оставался диаметром 8 CSS px.
    const matrix = svg.getScreenCTM();
    markerScaleX = matrix ? 1 / Math.max(0.001, Math.hypot(matrix.a, matrix.b)) : 1;
    markerScaleY = matrix ? 1 / Math.max(0.001, Math.hypot(matrix.c, matrix.d)) : 1;
    // Координаты остановок кешируем при измерении, без чтения DOM на каждом кадре.
    stops = [...section.querySelectorAll('[data-timeline-stops] circle')].map(element => ({
      element,
      x: Number(element.getAttribute('cx')),
      y: Number(element.getAttribute('cy')),
    }));
    stops.forEach(stop => stop.element.setAttribute('r', '2'));
    render();
  }

  function updateStops(reset = false) {
    stops.forEach(({ element, x, y }, index) => {
      const fraction = fractions[index] ?? index / Math.max(1, stops.length - 1);
      const before = index > 0 ? Math.abs(fraction - fractions[index - 1]) : Infinity;
      const after = index < fractions.length - 1 ? Math.abs(fractions[index + 1] - fraction) : Infinity;
      const interval = Math.max(0.000001, Math.min(before, after));
      const proximity = reset ? 0 : Math.max(0, 1 - Math.abs(currentFraction - fraction) / (interval * 0.35));
      const eased = proximity * proximity * (3 - 2 * proximity);
      // Лёгкое увеличение до 1.4: точка встречает маркер и уменьшается вслед за ним.
      const scale = 1 + 0.4 * eased;
      element.setAttribute('transform', `translate(${x} ${y}) scale(${markerScaleX * scale} ${markerScaleY * scale}) translate(${-x} ${-y})`);
    });
  }

  function placeCursor() {
    const point = path.getPointAtLength(currentFraction * length);
    cursor.setAttribute('transform', `translate(${point.x} ${point.y}) scale(${markerScaleX} ${markerScaleY})`);
    updateStops();
  }

  function animateCursor(now) {
    motionFrame = 0;
    if (!motion) return;
    const progress = Math.max(0, Math.min(1, (now - motion.startedAt) / moveDuration));
    const eased = progress * progress * (3 - 2 * progress);
    currentFraction = motion.from + (motion.to - motion.from) * eased;
    placeCursor();
    if (progress < 1) motionFrame = requestAnimationFrame(animateCursor);
    else motion = null;
  }

  function moveCursorTo(target) {
    // Скролл внутри того же активного пункта не перезапускает движение.
    if (motion && motion.to === target) {
      placeCursor();
      return;
    }
    if (motionFrame) cancelAnimationFrame(motionFrame);
    motionFrame = 0;
    motion = null;
    if (Math.abs(currentFraction - target) < 0.000001) {
      currentFraction = target;
      placeCursor();
      return;
    }
    // Новая цель при быстром скролле берётся из текущей позиции без скачка.
    motion = { from: currentFraction, to: target, startedAt: performance.now() };
    motionFrame = requestAnimationFrame(animateCursor);
  }

  function render() {
    frame = 0;
    if (!centers.length || !length) return;
    if (reducedMotion.matches) {
      if (motionFrame) cancelAnimationFrame(motionFrame);
      motionFrame = 0;
      motion = null;
      section.classList.remove('is-timing-ready');
      items.forEach(item => item.classList.remove('is-active'));
      updateStops(true);
      activeIndex = -1;
      return;
    }
    const center = window.scrollY + window.innerHeight / 2;
    let nearest = 0;
    centers.forEach((value, i) => {
      if (Math.abs(value - center) < Math.abs(centers[nearest] - center)) nearest = i;
    });
    if (nearest !== activeIndex) {
      if (activeIndex >= 0) items[activeIndex].classList.remove('is-active');
      items[nearest].classList.add('is-active');
      activeIndex = nearest;
    }
    moveCursorTo(fractions[nearest]);
    section.classList.add('is-timing-ready');
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(render);
  }

  /* Внешний файл содержит только геометрию; inline-путь остаётся запасным. */
  async function loadPath() {
    try {
      const response = await fetch(svg.dataset.src);
      if (!response.ok) return;
      const source = new DOMParser().parseFromString(await response.text(), 'image/svg+xml');
      const sourcePath = source.querySelector('[data-timeline-path], path');
      const sourceStops = [...source.querySelectorAll('circle:not([data-timeline-cursor])')];
      const viewBox = source.documentElement.getAttribute('viewBox');
      if (!sourcePath || !viewBox) return;
      // Копируем геометрию без переноса скриптов и обработчиков из SVG.
      path.setAttribute('d', sourcePath.getAttribute('d'));
      svg.setAttribute('viewBox', viewBox);
      if (sourceStops.length === items.length) {
        const stops = section.querySelector('[data-timeline-stops]');
        stops.replaceChildren(...sourceStops.map(stop => {
          const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
          for (const attr of ['cx', 'cy']) circle.setAttribute(attr, stop.getAttribute(attr) || '0');
          circle.setAttribute('r', '2');
          return circle;
        }));
        // Находим каждую остановку вдоль пути, как в примере с сердечком.
        const total = path.getTotalLength();
        fractions = sourceStops.map(stop => {
          const x = Number(stop.getAttribute('cx'));
          const y = Number(stop.getAttribute('cy'));
          let best = 0;
          let distance = Infinity;
          for (let step = 0; step <= 1200; step++) {
            const p = path.getPointAtLength(total * step / 1200);
            const d = (p.x - x) ** 2 + (p.y - y) ** 2;
            if (d < distance) { distance = d; best = step / 1200; }
          }
          return best;
        });
      }
      measure();
    } catch {
      // При недоступном файле работает встроенная линия с точками.
    }
  }

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', measure);
  window.addEventListener('pageshow', measure);
  reducedMotion.addEventListener('change', schedule);
  if ('ResizeObserver' in window) new ResizeObserver(measure).observe(list);
  if (document.fonts) document.fonts.ready.then(measure);
  window.addEventListener('load', measure, { once: true });
  measure();
  loadPath();
})();
